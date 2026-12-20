"use server";

import { cache } from "react";
import { headers } from "next/headers";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getDb, dbBatch } from "@/db/client";
import {
  inventoryUnits as inventoryUnitsTable,
  productImages as productImagesTable,
  products as productsTable,
  storeSettings,
} from "@/db/schema";
import type { Db } from "@/db/client";
import type {
  InventoryUnit,
  Product,
  StoreSettings,
  UnitCondition,
} from "@/types";
import { attemptWithRetry, pesanError } from "@/lib/retry";
import {
  getCachedPublicImageUrls,
  getCachedPublicSnapshot,
  getPublicSnapshotGeneration,
  getStalePublicSnapshot,
  putCachedPublicImageUrls,
  putCachedPublicSnapshot,
} from "@/lib/public-snapshot-cache";
import { consumeRateLimit } from "@/lib/rate-limit";
import { pickClientIp } from "@/lib/client-ip";
import { backendOffline, fail, ok, toISO, toNumber, type ActionResult } from "./_helpers";
import { mapStoreSettings } from "./_mappers";

/**
 * Batas baca etalase publik per IP, untuk getPublicInventory,
 * getPublicSnapshot, getPublicStoreSettings, dan getPublicImageUrls.
 *
 * Keempatnya action `use server` tanpa login, jadi tanpa kuota siapa pun
 * bisa menyapu seluruh katalog. Nilainya sengaja jauh di atas pemakaian
 * nyata: satu render halaman publik memakai sekitar 5 token (snapshot di
 * layout, pengaturan toko di komponen JSON-LD, peta gambar di
 * generateMetadata dan di komponen JSON-LD, dan satu token lagi untuk
 * getPublicInventory yang dipanggil di dalam snapshot), dan etalase ini
 * cuma 12 halaman x 2 locale. Satu crawl penuh memakai sekitar 120 token,
 * jadi 600/menit memberi ruang 5x lipatan, cukup untuk Googlebot maupun
 * satu kantor yang banyak orangnya browsing lewat satu IP, sementara
 * penyapu tetap terikat di 600 permintaan per menit.
 */
const PUBLIK_PER_IP_LIMIT = 600;
const PUBLIK_PER_IP_WINDOW_MS = 60_000;

/**
 * Pembaca IP pengunjung untuk menjadi kunci rate limit. Logikanya sama
 * dengan yang dipakai login dan tracking, di src/lib/client-ip.ts, supaya
 * keduanya tidak bisa berbeda. Kalau headernya hilang, semua permintaan
 * digabung ke satu kunci global, yang membuat batasnya lebih ketat, bukan
 * lebih longgar.
 */
async function getPublicClientId(): Promise<string> {
  return pickClientIp(await headers());
}

/**
 * Potong satu kuota baca publik. Kembalikan null kalau boleh lewat, atau
 * pesan penolakan kalau sudah habis. Kuncinya sengaja satu bucket untuk
 * ketiga action, supaya menyapu ketiganya bergantian tidak menambah kuota.
 */
async function consumePublicQuota(): Promise<string | null> {
  const clientId = await getPublicClientId();
  const hasil = consumeRateLimit(
    `publik-ip:${clientId}`,
    PUBLIK_PER_IP_LIMIT,
    PUBLIK_PER_IP_WINDOW_MS
  );
  if (hasil.allowed) return null;
  return `Terlalu banyak permintaan. Coba lagi dalam ${hasil.retryAfterSeconds} detik.`;
}

export type PublicStockItem = {
  unitId: number;
  productId: number;
  brand: string;
  modelName: string;
  specs: string;
  imageUrl: string;
  officialImages: string[];
  secondImages: string[];
  condition: UnitCondition;
  sellingPrice: number;
  createdAt: string;
  imeiTail: string;
};

type PublicInventoryRow = {
  brand: string;
  model_name: string;
  specs: string;
  image_url: string;
  official_images: string[] | null;
  second_images: string[] | null;
  condition: UnitCondition;
  selling_price: string;
  unit_created_at: Date | string;
  unit_id: number | string;
  imei_tail: string;
  product_id: number | string;
};

/**
 * Etalase ready-stock publik (FR-D-01). Baca dari view v_public_inventory:
 * hanya kolom aman, purchase_cost tidak pernah keluar. Tanpa login.
 * View didefinisikan sekali di migrasi SQL, jadi di sini dibaca lewat SQL
 * berparameter (aman dari injection) lewat koneksi Drizzle yang sama.
 */
export async function getPublicInventory(opts?: {
  brand?: string;
  condition?: UnitCondition;
  limit?: number;
}): Promise<ActionResult<PublicStockItem[]>> {
  // Action tanpa login, jadi kuota dipotong sebelum query apa pun. getDb()
  // tidak disebut dulu supaya permintaan yang sudah habis kuota tidak sampai
  // ke database.
  const kuota = await consumePublicQuota();
  if (kuota) return fail(kuota);
  const db = getDb();
  if (!db) return backendOffline();
  // Nilai dari pemanggil publik bisa berbentuk apa saja saat runtime, jadi
  // tipe diperiksa dulu. Panjang dibatasi: parameter tetap terikat (bukan
  // injection), tapi string sangat panjang tidak perlu masuk ke query.
  // Pencocokan memakai strpos di bawah, bukan ILIKE, supaya %/_ dari
  // pemanggil tidak pernah berfungsi sebagai wildcard pola.
  const brandInput = typeof opts?.brand === "string" ? opts.brand.trim().slice(0, 100) : "";
  const brand = brandInput ? brandInput : null;
  const condition = typeof opts?.condition === "string" ? opts.condition.slice(0, 20) : null;
  const limitInput = typeof opts?.limit === "number" && Number.isFinite(opts.limit) ? opts.limit : 100;
  const limit = Math.min(Math.max(Math.trunc(limitInput), 1), 500);
  let result: PublicInventoryRow[];
  try {
    result = await db.execute<PublicInventoryRow>(sql`
      select brand, model_name, specs, image_url, official_images, second_images,
             condition, selling_price, unit_created_at, product_id, unit_id, imei_tail
        from public.v_public_inventory
       where (${brand}::text is null or strpos(lower(brand), lower(${brand})) > 0)
         and (${condition}::text is null or condition::text = ${condition})
       order by unit_created_at desc
       limit ${limit}
    `);
  } catch {
    return fail("Katalog sedang tidak dapat dimuat. Coba lagi sebentar.");
  }
  return ok(
    result.map((r) => ({
      unitId: Number(r.unit_id),
      productId: Number(r.product_id),
      brand: r.brand,
      modelName: r.model_name,
      specs: r.specs,
      imageUrl: r.image_url,
      officialImages: r.official_images ?? [],
      secondImages: r.second_images ?? [],
      condition: r.condition,
      sellingPrice: toNumber(r.selling_price),
      createdAt:
        r.unit_created_at instanceof Date
          ? r.unit_created_at.toISOString()
          : String(r.unit_created_at),
      imeiTail: r.imei_tail,
    }))
  );
}

/*
 * Pengaturan toko dibaca dua kali dalam satu render: sekali oleh
 * getPublicSnapshot untuk seed etalase, sekali lagi oleh StoreJsonLd untuk
 * structured data. Keduanya mengembalikan baris yang sama, jadi tanpa cache
 * satu render halaman publik menjalankan lebih dari lima query database.
 * Pool koneksi dibagi seluruh proses (DB_POOL_MAX, bawaan 12 di
 * src/db/client.ts), jadi beberapa render yang datang bersamaan bisa
 * menghabiskan seluruh pool dan request berikutnya menunggu tanpa batas.
 *
 * Gejalanya terlihat di produksi pada 29 September: halaman ringan seperti
 * /robots.txt dan /api/health/live tetap 0,1 detik, sementara /id, /en,
 * /id/about, dan /id/warranty semuanya timeout bersamaan begitu ada lebih
 * dari satu pengunjung. Setelah tiga kegagalan health check berturut-turut,
 * container ditandai unhealthy dan Traefik membalas 503 "no available
 * server" selama sekitar 90 detik.
 *
 * cache() React dipakai, bukan Map global: Map global akan menahan data
 * yang bisa diubah Admin lebih lama dari satu request, sedangkan cache
 * React lahir dan mati bersama render yang memakainya. Admin mengubah
 * pengaturan lalu muat ulang, dan halaman berikutnya langsung membaca
 * nilai baru tanpa perlu menunggu waktu kedaluwarsa.
 */
const cacheStoreSettings = cache(async (): Promise<ActionResult<StoreSettings>> => {
  const db = getDb();
  if (!db) return backendOffline();
  try {
    const [row] = await db.select().from(storeSettings).where(eq(storeSettings.id, 1));
    if (!row) return fail("Pengaturan toko belum tersedia. Muat ulang halaman, kalau tetap tampil hubungi pengelola server.");
    return ok(mapStoreSettings(row));
  } catch {
    return fail("Pengaturan toko belum bisa dimuat. Coba lagi sebentar.");
  }
});

/** Profil toko publik untuk landing page (FR-D-01). Tanpa login. */
export async function getPublicStoreSettings(): Promise<ActionResult<StoreSettings>> {
  // Kuota dipotong di luar cache, sebelum query apa pun, sama seperti
  // getPublicImageUrls. cacheStoreSettings() tetap dipakai supaya pembacaan
  // yang sama di dalam satu request tidak menambah query database.
  const kuota = await consumePublicQuota();
  if (kuota) return fail(kuota);
  return cacheStoreSettings();
}

/**
 * Peta path -> URL publik untuk SELURUH file di product_images.
 *
 * Slide carousel dan kartu alasan di halaman depan memuat copy pemasaran yang
 * dikurasi manusia, jadi daftar fotonya tidak bisa dibangkitkan dari database;
 * yang bisa dipindah ke database hanya lokasi filenya. Peta ini dibaca di server
 * component lalu dikasih ke komponen klien sebagai prop, supaya tidak ada dua
 * daftar lokasi yang bisa berbeda dan peta ini tidak ikut tersimpan ke
 * localStorage milik store.
 *
 * Filter kind sengaja tidak dipakai. Dulu fungsi ini hanya mengambil baris
 * kind = "hero", padahal foto yang dirujuk halaman depan tidak semuanya
 * hero: kartu "IMEI ditulis di nota" memakai foto produk second, dan
 * "Cicilan dan tukar tambah" memakai foto Samsung A55. Keduanya kind official,
 * jadi dengan filter itu keduanya diam-diam jatuh kembali ke path lokal
 * tanpa ada yang salah terlihat.
 *
 * Seluruh registry cuma 38 baris dengan URL sekitar 100 karakter, jadi
 * seluruhnya dikirim, bukan disaring per halaman. Menyaringnya memang hemat
 * sedikit, tapi pemanggil jadi harus tahu daftar path-nya sebelum menanyakan
 * lokasi file, sementara daftar itu justru hidup di komponen klien.
 *
 * Kegagalan di sini sengaja tidak fatal: pemanggil memakai path lokal sebagai
 * cadangan, jadi lebih baik peta kosong daripada halaman depan tidak termuat.
 */
const cacheImageUrls = cache(async (): Promise<Record<string, string>> => {
  const db = getDb();
  if (!db) return {};
  try {
    const rows = await db
      .select({
        path: productImagesTable.path,
        publicUrl: productImagesTable.publicUrl,
      })
      .from(productImagesTable);
    return Object.fromEntries(rows.map((r) => [r.path, r.publicUrl]));
  } catch {
    return {};
  }
});

export async function getPublicImageUrls(): Promise<Record<string, string>> {
  // Kuota diperiksa di sini, di luar cache, dan hanya sekali per render.
  //
  // Urutannya penting. consumePublicQuota() membaca header permintaan, jadi
  // ia harus dipanggil satu kali per request, bukan sekali per pemanggil.
  // Halaman depan memanggil fungsi ini dua kali dalam satu render, dari
  // page.tsx dan dari StoreJsonLd. Kalau kuota dicek di dalam cache, satu
  // request memakai dua kuota dan batasnya jadi setengah dari yang
  // dimaksud. Kalau dicek seperti di bawah, request kedua membaca hasil
  // cache dan tidak menambah pemakaian.
  if (await consumePublicQuota()) return {};
  // Cache proses 60 detik yang sama dengan snapshot publik: registry gambar
  // berubah hanya lewat mutasi produk, dan mutasi itu sudah membuang cache
  // lewat invalidatePublicSnapshotCache().
  const generasiBaca = getPublicSnapshotGeneration();
  const dariCache = getCachedPublicImageUrls();
  if (dariCache) return dariCache;
  const hasil = await cacheImageUrls();
  // Hasil kosong tidak di-cache: cacheImageUrls mengembalikan {} juga saat
  // database gagal, dan meng-cache kegagalan itu akan menahan foto kosong
  // selama 60 detik setelah database pulih.
  if (Object.keys(hasil).length > 0) putCachedPublicImageUrls(hasil, Date.now(), generasiBaca);
  return hasil;
}

export type PublicSnapshot = {
  storeSettings: StoreSettings;
  products: Product[];
  inventoryUnits: InventoryUnit[];
  /*
   * Penanda perjalanan saja: seed ini sengaja dipangkas layout karena
   * rute awal pengunjung tidak membaca daftar produk dan unit.
   * Field ini tidak pernah disimpan ke cache proses karena layout
   * menambahkannya lewat spread baru sesudah membaca cache.
   */
  productsDeferred?: boolean;
};

/* Cadangan untuk galat tanpa pesan, misalnya TypeError dari balapan cache kolom. */
const PESAN_GAGAL_SNAPSHOT = "Data toko belum bisa dimuat. Muat ulang halaman, lalu coba lagi.";

/*
 * Satu kali pembacaan snapshot. Melempar galat, bukan mengembalikan
 * ActionResult, supaya attemptWithRetry bisa membedakan pembacaan yang berhasil
 * dengan pembacaan yang gagal. Kegagalan dari ketiga query jadi satu jalur
 * lempar yang sama, sehingga semuanya bisa diulang dengan aturan yang sama.
 */
async function bacaSnapshot(db: Db): Promise<PublicSnapshot> {
  const [settingsResult, inventoryResult, productRows, everHadRows] = await dbBatch([
    // Langsung ke cacheStoreSettings, bukan lewat getPublicStoreSettings:
    // token kuota request ini sudah dipotong di getPublicSnapshot, jadi
    // memanggil action publiknya di sini menagih bucket yang sama dua kali.
    () => cacheStoreSettings(),
    () => getPublicInventory({ limit: 500 }),
    () =>
      db
        .select()
        .from(productsTable)
        .where(eq(productsTable.isActive, true))
        .orderBy(productsTable.createdAt),
    /*
     * Product mana yang punya atau pernah punya unit, apa pun statusnya.
     *
     * Query ini menjawab pertanyaan yang tidak bisa dijawab dari hasil
     * query lain di fungsi ini. getPublicInventory membaca
     * v_public_inventory, dan view itu difilter status = 'available', jadi
     * unit sold dan in_service tidak pernah sampai ke browser. Tanpa query ini
     * produk yang unitnya sudah terjual atau sedang diservis terlihat identik
     * dengan produk yang belum pernah didaftarkan, dan etalase_thenampilkan
     * label "belum ada unit" untuk barang yang jelas pernah ada di rak.
     *
     * Yang dibaca hanya product_id. Tidak ada IMEI, tidak ada harga beli,
     * tidak ada nama pelanggan, jadi yang terkirim ke browser tetap tidak
     * memuat PII unit.
     */
    () =>
      db
        .selectDistinct({ productId: inventoryUnitsTable.productId })
        .from(inventoryUnitsTable)
        .where(
          and(
            isNotNull(inventoryUnitsTable.productId),
            eq(inventoryUnitsTable.isDemo, false)
          )
        ),
  ]);
  if ("error" in settingsResult) throw new Error(settingsResult.error);
  if ("error" in inventoryResult) throw new Error(inventoryResult.error);

  const pernahPunyaUnit = new Set<number>();
  for (const row of everHadRows) {
    if (row.productId !== null) pernahPunyaUnit.add(Number(row.productId));
  }

  const productMap = new Map<number, Product>();
  for (const row of productRows) {
    productMap.set(row.id, {
      id: row.id,
      brand: row.brand,
      model_name: row.modelName,
      specs: row.specs,
      default_price: toNumber(row.defaultPrice),
      image_url: row.imageUrl,
      official_images: row.officialImages ?? [],
      second_images: row.secondImages ?? [],
      created_at: toISO(row.createdAt),
      pernah_punya_unit: pernahPunyaUnit.has(row.id),
    });
  }

  const inventoryUnits: InventoryUnit[] = inventoryResult.data.map((item) => {
    if (!productMap.has(item.productId)) {
      productMap.set(item.productId, {
        id: item.productId,
        brand: item.brand,
        model_name: item.modelName,
        specs: item.specs,
        default_price: item.sellingPrice,
        image_url: item.imageUrl,
        official_images: item.officialImages,
        second_images: item.secondImages,
        created_at: item.createdAt,
        // Produk ini masuk lewat v_public_inventory, jadi jelas punya unit
        // available. Penanda ini tidak mungkin salah: produk yang tidak punya
        // unit apa pun tidak akan pernah muncul di view tersebut.
        pernah_punya_unit: true,
      });
    }
    return {
      id: item.unitId,
      product_id: item.productId,
      imei: `****${item.imeiTail}`,
      condition: item.condition,
      // Jangan pernah membawa purchase_cost ke client public.
      purchase_cost: 0,
      selling_price: item.sellingPrice,
      status: "available",
      created_at: item.createdAt,
    };
  });

  return {
    storeSettings: settingsResult.data,
    products: [...productMap.values()],
    inventoryUnits,
  };
}

/**
 * Snapshot minimum untuk komponen publik. View v_public_inventory tidak pernah
 * menyertakan purchase_cost, sehingga data ini aman untuk browser.
 *
 * Pembacaan diulang sekali saat gagal. Tanpa itu, satu balapan antara dua
 * pembacaan pertama yang berjalan bersamaan membuat seluruh etalase kosong:
 * komponen publik membaca inventoryUnits.length sehingga landing page
 * menulis "0 unit ada di toko", dan jam buka, telepon, serta alamat ikut
 * kosong karena snapshot yang gagal dikosongkan semua. Gejalanya tidak terlihat
 * dari halaman, hanya dari isi yang hilang, jadi lebih baik diulang sekali
 * daripada diturunkan ke status gagal.
 */
export async function getPublicSnapshot(): Promise<ActionResult<PublicSnapshot>> {
  // Kuota dipotong sebelum snapshot, tapi bacaSnapshot di bawah memanggil
  // getPublicInventory yang memotong satu token lagi dari bucket yang sama.
  // Pengaturan toko di sana justru dibaca lewat cacheStoreSettings langsung,
  // supaya snapshot tidak menagih token ketiga.
  const kuota = await consumePublicQuota();
  if (kuota) return fail(kuota);

  /*
   * Snapshot segar dari cache proses dipakai apa adanya. Kuota tetap
   * dipotong lebih dulu, jadi cache tidak membuka jalan pintas untuk
   * menyapu katalog tanpa batas. Kegagalan pembacaan tidak pernah masuk
   * cache: putCachedPublicSnapshot hanya dipanggil untuk hasil yang lolos
   * di bawah.
   */
  const generasiBaca = getPublicSnapshotGeneration();
  const dariCache = getCachedPublicSnapshot();
  if (dariCache) return ok(dariCache);

  const db = getDb();
  if (!db) return backendOffline();

  /*
   * Pembacaan yang sama dipakai bersama ketika sedang berjalan.
   *
   * Satu render halaman publik memakai delapan query. Kalau delapan pengunjung
   * datang bersamaan, permintaannya jadi 64 query, dan itu jauh melewati pool
   * yang tersedia. postgres.js tidak menguras antrean query yang menunggu
   * koneksi kecuali socket connect atau ditutup, jadi permintaan yang
   * antre tidak dilayani sampai koneksi berikutnya idle lewat idle_timeout.
   * Gejalanya terlihat di produksi pada 29 September 2026 dan diuji ulang
   * secara lokal pada 1 Oktober 2026: delapan request bersamaan selesai dalam 10
   * sampai 20 detik, bukan 1 detik seperti satu request.
   *
   * Pembacaan yang dipakai bersama hanya hidup selama dia belum selesai. begitu
   * ia ditolak, slot-nya langsung dikosongkan: kalau tidak, semua permintaan
   * yang kebetulan menumpang akan ikut gagal padahal sebenarnya mereka bisa
   * berhasil dengan pembacaan sendiri. Percobaan ulang juga mengambil klien
   * baru dari getDb(), karena klien yang dipakai percobaan pertama bisa sudah
   * dibuang oleh withConnectionGuard atau dbBatchStep di tengah jalan.
   *
   * Soal kesegaran: pada kasus biasa yang dibagikan berjarak beberapa ratus
   * milidetik. Pada kasus ketika satu langkahnya macet sampai batas 10 detik,
   * semua penumpang ikut menunggu dan ikut gagal bersama. Itu pilihan yang
   * disengaja: lebih baik satu proses gagal bersama daripada delapan
   * pembacaan yang berebut koneksi yang tidak ada.
   */
  let percobaan = 0;
  let dipakai: Promise<PublicSnapshot> | undefined;
  // Generasi yang berlaku untuk promise yang dipakai pemanggilan INI,
  // ditangkap lokal saat promise ditetapkan (dibuat atau digabung). Slot
  // global tidak aman untuk ini: kreator bisa selesai dan mengosongkannya
  // sebelum joiner yang datang sesudah invalidasi sempat membaca.
  let generasiDipakai: number | undefined;
  const hasil = await attemptWithRetry(() => {
    // Percobaan kedua harus membaca ulang. Menunggu promise yang sama yang
    // sudah gagal hanya menambah jeda tanpa mengulang apa pun, dan retry.ts
    // justru dibuat untuk kasus balapan cache kolom Drizzle.
    // Slot hanya dikosongkan bila masih milik percobaan yang gagal ini;
    // promise in-flight milik request lain tidak boleh ikut terhapus.
    if (percobaan++ > 0 && dipakai && bacaSnapshotBerjalan === dipakai) {
      bacaSnapshotBerjalan = undefined;
      generasiSnapshotBerjalan = undefined;
      generasiDipakai = undefined;
    }

    dipakai = bacaSnapshotBerjalan;
    generasiDipakai = generasiSnapshotBerjalan;
    if (!dipakai) {
      // getDb() dipanggil ulang, bukan memakai db dari luar, supaya percobaan
      // kedua memakai klien yang masih hidup kalau yang pertama sudah dibuang.
      const dbSekarang = getDb();
      if (!dbSekarang) return Promise.reject(new Error("klien database tidak tersedia"));
      const berjalan = bacaSnapshot(dbSekarang);
      bacaSnapshotBerjalan = berjalan;
      generasiSnapshotBerjalan = generasiBaca;
      generasiDipakai = generasiBaca;
      // Jangan simpan pembacaan yang gagal: penumpangnya akan ikut gagal
      // semua, padahal permintaan berikutnya bisa berhasil dengan bacaan sendiri.
      berjalan.catch(() => {
        if (bacaSnapshotBerjalan === berjalan) {
          bacaSnapshotBerjalan = undefined;
          generasiSnapshotBerjalan = undefined;
        }
      });
      dipakai = berjalan;
    }
    return dipakai;
  });
  try {
    if (!hasil.ok) {
      // Stale-if-error: database sedang sakit, sajikan snapshot terakhir
      // yang masih dalam umur stale daripada etalase kosong. Entri stale
      // tidak ditulis ulang sebagai segar, jadi jendela 5 menit tetap dari
      // saat snapshot itu berhasil dibaca.
      const stale = getStalePublicSnapshot();
      if (stale) return ok(stale);
      return fail(pesanError(hasil.error, PESAN_GAGAL_SNAPSHOT));
    }
    // Hanya hasil sukses yang masuk cache 60 detik. Mutasi portal membuang
    // entri ini lewat invalidatePublicSnapshotCache() di actions produk,
    // inventaris, POS, dan pengaturan.
    // Generasinya milik PEMBUAT promise bersama, ditangkap lokal per
    // pemanggilan saat promise ditetapkan. Penumpang yang bergabung
    // sesudah invalidasi membawa generasi lama itu, sehingga
    // putCachedPublicSnapshot menolaknya; tanpa generasi lokal sama
    // sekali (slot sudah dikosongkan kreator), penulisan dilewati.
    if (generasiDipakai !== undefined) {
      putCachedPublicSnapshot(hasil.value, Date.now(), generasiDipakai);
    }
    return ok(hasil.value);
  } finally {
    // Hanya pembacaan milik permintaan inilah yang boleh dikosongkan. Pembacaan
    // yang dibuat permintaan lain tetap dibiarkan sampai selesai.
    if (dipakai && bacaSnapshotBerjalan === dipakai) {
      bacaSnapshotBerjalan = undefined;
      generasiSnapshotBerjalan = undefined;
    }
  }
}

/**
 * Pembacaan snapshot yang sedang berjalan, dibagi semua pemanggilan
 * getPublicSnapshot dalam satu render. Dideklarasi di awal file supaya tidak
 * ada risiko referensi sebelum deklarasi (temporal dead zone).
 */
let bacaSnapshotBerjalan: Promise<PublicSnapshot> | undefined;
/**
 * Generasi cache saat promise bersama DI BUAT, bukan saat penumpang
 * bergabung. Penumpang yang datang sesudah invalidasi menangkap generasi
 * baru; bila generasi penumpang dipakai untuk putCachedPublicSnapshot,
 * data pra-mutasi dari promise lama tersimpan lagi sebagai segar 60 detik.
 */
let generasiSnapshotBerjalan: number | undefined;
