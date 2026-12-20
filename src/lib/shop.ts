import { formatIDR } from "./utils.ts";
import { referencePriceOf } from "./catalogue-notify.ts";
import type { InventoryUnit, Product, UnitTag } from "@/types";
import type { ProductCardItem } from "@/components/public/product-card";

/* Boilerplate etalase: satu-satunya tempat untuk daftar merek,
   format harga, nomor WA, mapping unit, dan logika filter.
   Dipakai beranda + katalog agar tidak ada duplikasi. */

export const BRANDS = ["all", "Apple", "Samsung", "Xiaomi", "Oppo", "Vivo"] as const;
export type BrandFilter = (typeof BRANDS)[number];
export type ConditionFilter = "all" | "new" | "second";
export type SortOrder = "newest" | "lowest" | "highest" | "az";

/* Host foto generik yang tidak boleh tampil di etalase. Unit second yang
   belum punya foto asli memakai foto resmi model yang sama, bukan render
   acak dari internet. */
const DUMMY_HOSTS = ["images.unsplash.com", "picsum.photos", "placehold.co", "via.placeholder.com"];

/**
 * Nilai foto harus benar-benar bisa dirender, bukan sekadar string.
 *
 * Filter versi lama hanya memblokir empat host placeholder dan tidak pernah
 * memeriksa bentuk nilainya, jadi
 * "undefined/storage/v1/object/public/product-images/products/placeholder.svg"
 * lolos ke etalase. String itu hasil template literal yang host Storage-nya
 * tidak terisi, jadi ikut terpaket ke browser di setiap halaman.
 *
 * Dua bentuk yang sah tetap diterima: URL http/https yang bisa di-parse, dan
 * path same-origin seperti "/products/iphone-13-1.jpg" yang dipakai mode lokal.
 * "//host/path" tidak boleh ikut lolos karena dibaca browser sebagai
 * protocol-relative URL ke host lain, bukan path di server sendiri.
 */
function isUsablePhoto(src: string): boolean {
  if (src.startsWith("//")) return false;
  if (src.startsWith("/")) return true;
  try {
    const url = new URL(src);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function isRealPhoto(src: string | undefined | null): src is string {
  if (typeof src !== "string") return false;
  const value = src.trim();
  if (value === "") return false;
  if (DUMMY_HOSTS.some((h) => value.includes(h))) return false;
  return isUsablePhoto(value);
}

/* Rp8.499.000 menjadi Rp8,5 jt untuk headline yang ringkas */
export function shortIDR(n: number) {
  if (!Number.isFinite(n)) return formatIDR(0);
  if (n >= 1_000_000) {
    const jt = Math.round(n / 100_000) / 10;
    return `Rp${String(jt).replace(".", ",")} jt`;
  }
  if (n >= 1_000) return `Rp${Math.round(n / 1_000)} rb`;
  return formatIDR(n);
}

// Unit tanpa katalog (product_id NULL) tidak pernah sampai ke sini lewat jalur
// publik: v_public_inventory memakai JOIN, jadi etalase hanya menampilkan unit
// yang punya produk. Tanpa itu, kartu akan jatuh ke teks fallback
// "HP"/"Smartphone" tanpa foto dan tanpa spesifikasi.
// Lihat migrasi 20260927180000_nullable_inventory_unit_product.sql.
/**
 * Teks yang dipakai unitLabel kalau tidak ada data yang bisa dipercaya.
 *
 * Diekspor karena ini keputusan yang harus terlihat, bukan sekadar string.
 * Pemakainya nota pelanggan: kalau label sebuah unit sama dengan nilai ini,
 * nota tidak boleh berpura-pura tahu modelnya dan harus menyatakan terus
 * terang bahwa yang sah adalah IMEI-nya.
 */
export const UNIT_LABEL_UNKNOWN = "Model tidak tercatat";

/**
 * Label unit untuk daftar inventaris portal DAN untuk nota pelanggan.
 *
 * Unit yang punya katalog memakai merek dan model dari products. Unit trade-in
 * sengaja punya product_id null karena handset yang pelanggan tukar tidak ada
 * di katalog, jadi labelnya diambil dari trade_in_records.original_brand_model
 * lewat trade_in_model. Tanpa ini kolom model kosong dan tabel inventaris
 * tidak bisa dicari menurut tipe HP.
 *
 * Ini satu-satunya tempat yang menerjemahkan product_id menjadi teks. Halaman
 * mana pun yang butuh nama unit wajib lewat sini, bukan mencari produknya
 * sendiri: mencari sendiri membuat product_id null jadi label kosong, dan
 * label kosong di nota garansi berarti pelanggan memegang dokumen yang salah
 * menyebut handset yang ia beli.
 *
 * `productById` adalah indeks opsional untuk pemanggil yang memberi label
 * banyak unit sekaligus. Tanpa itu, setiap unit memindai seluruh daftar
 * produk, jadi daftar inventaris membayar O(unit x produk).
 */
export function unitLabel(
  unit: InventoryUnit,
  products: Product[],
  productById?: ReadonlyMap<number, Product>
): string {
  const product =
    unit.product_id === null
      ? undefined
      : productById
        ? productById.get(unit.product_id)
        : products.find((p) => p.id === unit.product_id);
  if (product) return `${product.brand} ${product.model_name}`;
  if (unit.trade_in_model) return unit.trade_in_model;
  // product_id null tanpa trade_in_model berarti data trade-innya hilang.
  // Lebih jujur menampilkan itu daripada membiarkan kolom kosong.
  return UNIT_LABEL_UNKNOWN;
}

/*
 * Indeks katalog untuk membangun banyak kartu sekaligus.
 *
 * Versi per unit sebelumnya membayar tiga kerja berulang untuk setiap kartu:
 * products.find linear, filter foto produk yang sama berulang kali (termasuk
 * parsing URL), dan tagForUnit yang memindai seluruh daftar unit untuk
 * dibuang setelah satu kartu selesai. Pada batas etalase publik 500 unit
 * urutan kerjanya kuadratik terhadap jumlah unit.
 *
 * Indeks ini menghitung ketiganya sekali, lalu toCardItemFromCatalog hanya
 * membaca hasilnya. Urutan pemindaian unit dan aturan seri bestsellernya
 * sama persis dengan tagForUnit, jadi tag tiap kartu tidak berubah.
 */
export type CardCatalog = {
  productById: ReadonlyMap<number, Product>;
  bestsellerProductId: number;
  availableCountByProduct: ReadonlyMap<number, number>;
  hasUnits: boolean;
  // Cache foto per produk, diisi malas oleh toCardItemFromCatalog supaya
  // produk yang tidak ada kartunya tidak membayar parsing URL sama sekali.
  photosByProductId: Map<number, { officialOrFallback: string[]; secondReal: string[] }>;
};

export function buildCardCatalog(
  products: Product[],
  allUnits: InventoryUnit[] = []
): CardCatalog {
  const productById = new Map<number, Product>();
  for (const product of products) {
    // find versi lama selalu menang untuk baris pertama, jadi duplikat
    // product_id dalam daftar mempertahankan produk yang sama.
    if (!productById.has(product.id)) productById.set(product.id, product);
  }

  const soldByProduct = new Map<number, number>();
  const availableCountByProduct = new Map<number, number>();
  for (const u of allUnits) {
    if (u.product_id === null) continue;
    // Unit contoh tidak ikut hitung tag etalase: kartu dummy berlabel
    // Contoh, bukan Terlaris/Sisa 1, dan jumlahnya tidak boleh membuat
    // produk asli terlihat tinggal satu unit.
    if (u.is_demo) continue;
    if (u.status === "sold") {
      soldByProduct.set(u.product_id, (soldByProduct.get(u.product_id) ?? 0) + 1);
    } else if (u.status === "available") {
      availableCountByProduct.set(
        u.product_id,
        (availableCountByProduct.get(u.product_id) ?? 0) + 1
      );
    }
  }

  let bestsellerProductId = -1;
  let bestCount = 0;
  soldByProduct.forEach((count, pid) => {
    if (count > bestCount) {
      bestCount = count;
      bestsellerProductId = pid;
    }
  });

  return {
    productById,
    bestsellerProductId: bestCount > 0 ? bestsellerProductId : -1,
    availableCountByProduct,
    hasUnits: allUnits.length > 0,
    photosByProductId: new Map(),
  };
}

function preparedPhotos(
  catalog: CardCatalog,
  product: Product | undefined
): { officialOrFallback: string[]; secondReal: string[] } {
  if (!product) return { officialOrFallback: [], secondReal: [] };
  const cached = catalog.photosByProductId.get(product.id);
  if (cached) return cached;
  // filter(isRealPhoto) mengembalikan elemen aslinya, bukan salinan yang sudah
  // dipangkas, jadi nilai ber-spasi lolos validasi lalu tetap ber-spasi sampai
  // kartu merendernya. Yang masuk ke images harus nilai yang sama persis
  // dengan yang divalidasi.
  const official = (product.official_images ?? [])
    .filter(isRealPhoto)
    .map((v) => v.trim());
  const officialOrFallback =
    official.length > 0
      ? official
      : isRealPhoto(product.image_url)
        ? [(product.image_url as string).trim()]
        : [];
  const secondReal = (product.second_images ?? [])
    .filter(isRealPhoto)
    .map((v) => v.trim());
  const prepared = { officialOrFallback, secondReal };
  catalog.photosByProductId.set(product.id, prepared);
  return prepared;
}

function tagFromCatalog(
  unit: InventoryUnit,
  catalog: CardCatalog
): UnitTag | undefined {
  if (unit.is_demo) return undefined;
  if (unit.product_id === null) return undefined;
  if (unit.status !== "available" || !catalog.hasUnits) return undefined;
  if (
    catalog.bestsellerProductId !== -1 &&
    unit.product_id === catalog.bestsellerProductId
  ) {
    return "bestseller";
  }
  if ((catalog.availableCountByProduct.get(unit.product_id) ?? 0) === 1) {
    return "laststock";
  }
  return undefined;
}

export function toCardItemFromCatalog(
  unit: InventoryUnit,
  catalog: CardCatalog
): ProductCardItem {
  const product =
    unit.product_id === null
      ? undefined
      : catalog.productById.get(unit.product_id);
  const price = unit.selling_price;
  const { officialOrFallback, secondReal } = preparedPhotos(catalog, product);
  const used = secondReal.length > 0 ? secondReal : officialOrFallback;
  return {
    unitId: unit.id,
    imeiTail: unit.imei?.slice(-4) ?? "",
    brand: product?.brand || "HP",
    modelName: product?.model_name || "Smartphone",
    specs: product?.specs || "",
    // slice supaya kartu tidak berbagi array yang sama dengan kartu lain
    // dari produk yang sama. Salinan 3 sampai 5 elemen ini tetap jauh
    // lebih murah daripada menjalankan filter foto ulang per unit.
    images:
      unit.condition === "new"
        ? officialOrFallback.slice()
        : used.slice(),
    condition: unit.condition,
    price,
    // newPrice hanya boleh isi kalau produknya punya harga acuan yang
    // benar-benar positif. Unit trade-in bisa punya produk yang default_price-nya
    // masih 0 karena toko belum menetapkan harga unit barunya, dan angka nol
    // itu akan tampil sebagai "Barunya Rp0" di sebelah harga jual yang
    // sebenarnya. referencePriceOf dipakai supaya kartu unit second dan kartu
    // model tanpa unit memakai aturan yang sama.
    newPrice:
      unit.condition === "second"
        ? referencePriceOf(product?.default_price)
        : undefined,
    monthly: Math.round(price / 12),
    created_at: unit.created_at,
    tag: tagFromCatalog(unit, catalog),
    // Penanda bahwa foto yang tampil untuk unit second berasal dari
    // second_images, bukan foto resmi model. Kartu memakainya untuk menulis
    // keterangan foto di bawah gambar, supaya pembeli tahu foto itu foto
    // stok second toko, bukan render resmi.
    secondPhoto: unit.condition !== "new" && secondReal.length > 0,
    // Kartu meneruskan penanda ini ke badge Contoh di product-card.
    // Sumbernya unit.is_demo (kolom is_demo inventaris), bukan teks model,
    // supaya unit demo di bawah produk asli pun tetap berlabel.
    isDemo: unit.is_demo === true,
  };
}

export function toCardItem(
  unit: InventoryUnit,
  products: Product[],
  allUnits: InventoryUnit[] = []
): ProductCardItem {
  return toCardItemFromCatalog(unit, buildCardCatalog(products, allUnits));
}

/* Tag jujur dari data inventaris: produk dengan unit terjual terbanyak
   dapat "bestseller" (bila ada penjualan), produk yang tinggal 1 unit
   available dapat "laststock". Bestseller menang bila keduanya cocok. */
export function tagForUnit(
  unit: InventoryUnit,
  allUnits: InventoryUnit[]
): UnitTag | undefined {
  // Unit tanpa product_id adalah unit trade-in. Tanpa katalog, tidak ada
  // "produk" tempat tag ini dihitung, jadi jangan diberi label apa pun:
  // kalau ikut dihitung, semua unit trade-in digabung ke satu kunci null sehingga
  // mereka berebut bestseller dan salah hitung laststock.
  if (unit.is_demo) return undefined;
  if (unit.product_id === null) return undefined;
  if (unit.status !== "available" || allUnits.length === 0) return undefined;
  // Satu pemindaian untuk dua hitungan. Versi sebelumnya memindai ulang
  // seluruh daftar sekali lagi hanya untuk availableCount, jadi kartu
  // katalog membayar dua kali kerja yang sama. Urutan sisipan Map sold
  // tidak berubah: kunci baru tetap masuk saat pertama kali terlihat
  // sebagai unit sold, sehingga seri bestseller tetap dimenangkan
  // produk pertama dalam urutan daftar.
  const soldByProduct = new Map<number, number>();
  const availableByProduct = new Map<number, number>();
  for (const u of allUnits) {
    if (u.product_id === null) continue;
    if (u.is_demo) continue;
    if (u.status === "sold") {
      soldByProduct.set(u.product_id, (soldByProduct.get(u.product_id) ?? 0) + 1);
    } else if (u.status === "available") {
      availableByProduct.set(
        u.product_id,
        (availableByProduct.get(u.product_id) ?? 0) + 1
      );
    }
  }
  let bestId = -1;
  let bestCount = 0;
  soldByProduct.forEach((count, pid) => {
    if (count > bestCount) {
      bestCount = count;
      bestId = pid;
    }
  });
  if (bestCount > 0 && unit.product_id === bestId) return "bestseller";
  if ((availableByProduct.get(unit.product_id) ?? 0) === 1) return "laststock";
  return undefined;
}

/**
 * Produk yang belum pernah punya unit satu pun.
 *
 * Bedanya dengan "unitnya habis" itu penting dan tidak bisa diabaikan.
 * Etalase publik hanya menerima unit berstatus available, jadi unit sold dan
 * in_service tidak pernah sampai ke browser. Kalau helper ini hanya menghitung
 * unit yang terlihat, produk yang sudah pernah terjual ikut terbaca sebagai
 * produk yang belum pernah ada, dan label "belum ada unit" jadi pernyataan
 * yang salah untuk barang yang jelas pernah ada di rak.
 *
 * Karena itu sumber kebenarannya_products.pernah_punya_unit, yang diisi
 * getPublicSnapshot dari seluruh tabel inventory_units. Kalau field itu
 * undefined, helper jatuh ke menghitung unit yang tersedia di tangan, dan itu
 * benar untuk portal dan mode demo karena keduanya memang melihat semua unit.
 */
export function listProductsWithoutUnits(
  products: Product[],
  allUnits: InventoryUnit[]
): Product[] {
  return products.filter((p) => !pernahPunyaUnit(p, allUnits));
}

/**
 * True kalau produk ini punya atau pernah punya unit.
 *
 * Aturan pengambilannya satu fungsi supaya tidak bisa berbeda antara bagian
 * etalase: field dari database menang kalau ada, dan baru kalau tidak ada
 * baris unit yang cocok di tangan.
 */
export function pernahPunyaUnit(
  product: Product,
  allUnits: InventoryUnit[]
): boolean {
  if (typeof product.pernah_punya_unit === "boolean") {
    return product.pernah_punya_unit;
  }
  return allUnits.some((u) => u.product_id === product.id);
}

/**
 * Produk yang pernah punya unit tapi sekarang tidak ada yang bisa dijual.
 *
 * Bedanya dengan listProductsWithoutUnits: ini produk yang jelas pernah ada di
 * rak, jadi label yang tepat adalah "stok habis" dan bukan "belum ada unit".
 * Unitnya bisa sudah sold, atau sedang in_service, atau semuanya reserved.
 *
 * Query publik tidak pernah mengirim unit non-available, jadi membership
 * "punya unit available" harus dihitung dari allUnits yang benar-benar
 * diterima browser, bukan dari asumsi.
 */
export function listSoldOutProducts(
  products: Product[],
  allUnits: InventoryUnit[]
): Product[] {
  const adaYangBisaDijual = new Set(
    allUnits.filter((u) => u.status === "available").map((u) => u.product_id)
  );
  return products.filter(
    (p) => pernahPunyaUnit(p, allUnits) && !adaYangBisaDijual.has(p.id)
  );
}

/**
 * Terjemahkan nilai `?brand=` dari URL menjadi nama merek yang benar-benar
 * ada di data, tanpa membedakan huruf besar-kecil.
 *
 * Chip filter memakai nama kapital ("Apple"), tetapi tautan yang dibagikan
 * atau disalin dari address bar sering menulis `brand=apple` kecil. Membandingkan
 * langsung membuat pencocokan gagal dan filter diam-diam jatuh ke "all": grid
 * tetap menampilkan semua merek sementara alamat menulis filter aktif. Nilai
 * kosong, "all", atau merek yang tidak dikenal tetap jatuh ke "all".
 */
export function brandFromUrl(
  raw: string,
  products: Array<Pick<Product, "brand">>
): string {
  const q = raw.trim().toLowerCase();
  if (q === "" || q === "all") return "all";
  return products.find((p) => p.brand.toLowerCase() === q)?.brand ?? "all";
}

/**
 * Saring daftar produk dengan aturan yang sama seperti `filterItems`.
 *
 * `filterItems` menyaring kartu Ready Stock yang basisnya unit, sedangkan
 * `newProducts` bentuknya `Product[]`, jadi keduanya tidak bisa lewat fungsi itu
 * dan sebelumnya dikembalikan polos tanpa filter. Akibatnya di katalog memilih
 * "Apple" masih muncul kartu Samsung, dan pencarian yang tidak cocok apa pun
 * masih menampilkan "Baru saja habis" serta "Baru masuk katalog" sambil grid
 * utama menulis "Tidak ada yang cocok".
 *
 * Sigunya sengaja dibuat sama persis dengan `filterItems` supaya dua tempat itu
 * tidak bisa berbeda dalam semantik, dan test bisa memanggil keduanya dengan
 * argumen yang sama.
 */
export function filterProducts(
  products: Product[],
  opts: { brand: string; condition: string; query: string }
): Product[] {
  const q = opts.query.trim().toLowerCase().replace(/\s+/g, " ");
  return products.filter((p) => {
    if (opts.brand !== "all" && p.brand !== opts.brand) return false;
    // Kondisi tidak bisa ditebak dari produk tanpa unit: yang ada di tangan
    // hanya `pernah_punya_unit`, bukan status unit Ready Stock. Jadi filter
    // kondisi sengaja TIDAK berlaku di sini, dan hanya merek serta kata kunci
    // yang menyaring. Model second hasil tukar tambah dan model baru bisa
    // sama-sama berada di kedua daftar ini, jadi menerapkan kondisi akan
    // menyembunyikan produk yang sebenarnya cocok.
    if (q === "") return true;
    return (
      p.model_name.toLowerCase().includes(q) ||
      p.brand.toLowerCase().includes(q) ||
      p.specs.toLowerCase().includes(q)
    );
  });
}

/**
 * Batasi daftar model tanpa unit menjadi maksimal satu per merek, mengikuti
 * urutan BRANDS (Apple, Samsung, Xiaomi, Oppo, Vivo).
 *
 * Halaman utama tidak boleh menumpuk kartu "Belum ada unit": dengan lima
 * merek, satu kartu per merek sudah cukup memberi tahu pembeli bahwa model
 * lain dari merek itu bisa diminta. Daftar lengkap tetap ada di halaman
 * katalog, jadi tidak ada model yang hilang dari situs. Input diasumsikan
 * sudah terurut terbaru-dulu seperti hasil listProducts, sehingga yang
 * terpilih adalah model terbaru tiap merek.
 */
export function limitOnePerBrand(products: Product[]): Product[] {
  return BRANDS.map((brand) => products.find((p) => p.brand === brand)).filter(
    (p): p is Product => p !== undefined
  );
}

/**
 * Unit yang benar-benar bisa dijual hari ini.
 *
 * Halaman yang membuat kartu etalase wajib lewat sini, bukan memfilter
 * status sendiri di tiap file. Kalau suatu halaman lupa filter status, unit
 * sold atau in_service ikut tampil seolah-olah bisa dibeli, dan produk yang
 * belum punya unit apa pun ikut terhitung tersedia.
 *
 * Unit contoh (is_demo) tetap lolos di sini supaya kartunya bisa
 * ditampilkan berlabel Contoh di mode demo lokal; di jalur live
 * v_public_inventory sudah menyaringnya di server dan POS menolak
 * penjualannya, jadi tidak pernah terbaca sebagai stok asli.
 */
export function sellableUnits(allUnits: InventoryUnit[]): InventoryUnit[] {
  return allUnits.filter((u) => u.status === "available");
}

export function filterItems(
  items: ProductCardItem[],
  opts: { brand: string; condition: string; query: string }
) {
  const q = opts.query.trim().toLowerCase().replace(/\s+/g, " ");
  return items.filter((item) => {
    if (opts.brand !== "all" && item.brand !== opts.brand) return false;
    if (opts.condition !== "all" && item.condition !== opts.condition) return false;
    if (q === "") return true;
    return (
      item.modelName.toLowerCase().includes(q) ||
      item.brand.toLowerCase().includes(q) ||
      item.specs.toLowerCase().includes(q)
    );
  });
}

/*
 * Kurasi beranda: tiga sampai empat unit dari daftar yang sudah lolos
 * sellableUnits, dipilih dari sinyal yang memang ada di data.
 *
 * Urutan prioritasnya disengaja. Unit second termurah lebih dulu karena
 * harga itu yang ditulis hero ("Second mulai RpX"), jadi foto dan harga di
 * hero selalu cocok dengan kartu pertamanya. Lalu unit bertag terlaris,
 * unit sisa satu, dan unit baru termurah. Sisa slot diisi unit terbaru.
 * Fungsi ini tidak menyaring status sendiri: pemanggil wajib memberi daftar
 * dari sellableUnits, sama seperti filterItems dan sortItems.
 */
export function pickCuratedItems(
  items: ProductCardItem[],
  limit = 4
): ProductCardItem[] {
  if (limit <= 0 || items.length === 0) return [];
  const picks: ProductCardItem[] = [];
  const seen = new Set<number>();
  const take = (item: ProductCardItem | undefined) => {
    if (!item || seen.has(item.unitId)) return;
    seen.add(item.unitId);
    picks.push(item);
  };
  const byPriceAsc = [...items].sort((a, b) => a.price - b.price);
  take(byPriceAsc.find((i) => i.condition === "second"));
  take(items.find((i) => i.tag === "bestseller"));
  take(items.find((i) => i.tag === "laststock"));
  take(byPriceAsc.find((i) => i.condition === "new"));
  take(byPriceAsc[0]);
  for (const item of sortItems(items, "newest")) {
    if (picks.length >= limit) break;
    take(item);
  }
  return picks.slice(0, limit);
}

export function sortItems(items: ProductCardItem[], order: SortOrder) {
  if (order === "lowest") return [...items].sort((a, b) => a.price - b.price);
  if (order === "highest") return [...items].sort((a, b) => b.price - a.price);
  if (order === "az")
    return [...items].sort((a, b) =>
      `${a.brand} ${a.modelName}`.localeCompare(`${b.brand} ${b.modelName}`, "id")
    );
  return [...items].sort((a, b) => b.created_at.localeCompare(a.created_at));
}
