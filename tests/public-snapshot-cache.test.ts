import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  PUBLIC_SNAPSHOT_STALE_TTL_MS,
  PUBLIC_SNAPSHOT_TTL_MS,
  getCachedPublicImageUrls,
  getCachedPublicSnapshot,
  getStalePublicSnapshot,
  invalidatePublicSnapshotCache,
  putCachedPublicImageUrls,
  putCachedPublicSnapshot,
} from "../src/lib/public-snapshot-cache.ts";
import type { PublicSnapshot } from "../src/lib/actions/public.ts";

/*
 * Cache snapshot publik 60 detik dijaga karena dua kegagalan berlawanan sama
 * berbahayanya:
 *
 * 1. Cache tidak pernah kedaluwarsa: etalase menampilkan unit yang sudah
 *    terjual atau harga lama sampai proses server restart.
 * 2. Cache tidak pernah terisi atau langsung dibuang: setiap render halaman
 *    publik kembali membaca empat query database, berebut pool dengan
 *    pengunjung lain, dan kalah saat pooler Supabase penuh.
 *
 * Test perilaku memakai parameter "sekarang" yang disuntikkan, jadi tidak ada
 * sleep dan tidak ada ketergantungan pada jam dinding. Test sumber di bawah
 * menjaga sisi lain: setiap mutasi portal yang mengubah snapshot wajib
 * memanggil invalidatePublicSnapshotCache(), supaya perubahan staf tidak
 * menunggu TTL habis. Cara membaca file sumber yang sama dipakai
 * tests/snapshot-retry.test.ts untuk getPublicSnapshot yang tidak bisa
 * diimpor di test (berkas "use server").
 */

function snapshotJadi(penanda: string): PublicSnapshot {
  return {
    storeSettings: { id: 1, penanda } as unknown as PublicSnapshot["storeSettings"],
    products: [],
    inventoryUnits: [],
  };
}

test("cache kosong tidak mengarang snapshot", () => {
  invalidatePublicSnapshotCache();
  assert.equal(getCachedPublicSnapshot(1_000), undefined);
});

test("snapshot segar terambil lagi di dalam jendela TTL", () => {
  invalidatePublicSnapshotCache();
  const nilai = snapshotJadi("segar");
  putCachedPublicSnapshot(nilai, 10_000);
  assert.equal(getCachedPublicSnapshot(10_000), nilai);
  assert.equal(
    getCachedPublicSnapshot(10_000 + PUBLIC_SNAPSHOT_TTL_MS - 1),
    nilai,
    "satu milidetik sebelum kedaluwarsa masih segar"
  );
});

test("snapshot kedaluwarsa tepat di batas TTL dan dibuang", () => {
  invalidatePublicSnapshotCache();
  putCachedPublicSnapshot(snapshotJadi("basi"), 10_000);
  assert.equal(
    getCachedPublicSnapshot(10_000 + PUBLIC_SNAPSHOT_TTL_MS),
    undefined,
    "di detik ke-60 entri sudah kedaluwarsa"
  );
  // Sekali terdeteksi kedaluwarsa, entri tidak segar lagi: waktu yang mundur
  // pun tidak menghidupkannya sebagai jawaban segar.
  assert.equal(getCachedPublicSnapshot(10_000), undefined);
});

test("setelah TTL lewat, nilai terakhir tetap ada sebagai stale terbatas", () => {
  invalidatePublicSnapshotCache();
  const nilai = snapshotJadi("stale");
  putCachedPublicSnapshot(nilai, 10_000);
  // Lewat TTL: bukan jawaban segar, tetapi masih boleh stale-if-error.
  assert.equal(getStalePublicSnapshot(10_000 + PUBLIC_SNAPSHOT_TTL_MS), nilai);
  assert.equal(
    getStalePublicSnapshot(10_000 + PUBLIC_SNAPSHOT_STALE_TTL_MS),
    nilai,
    "tepat di batas umur stale masih boleh disajikan"
  );
  assert.equal(
    getStalePublicSnapshot(10_000 + PUBLIC_SNAPSHOT_STALE_TTL_MS + 1),
    undefined,
    "lewat umur maksimum stale entri tidak lagi disajikan"
  );
});

test("snapshot baru menimpa stale, invalidasi membuang stale juga", () => {
  invalidatePublicSnapshotCache();
  putCachedPublicSnapshot(snapshotJadi("lama"), 10_000);
  const baru = snapshotJadi("baru");
  putCachedPublicSnapshot(baru, 200_000);
  assert.equal(getStalePublicSnapshot(200_001), baru);
  invalidatePublicSnapshotCache();
  assert.equal(getStalePublicSnapshot(200_002), undefined, "invalidasi mutasi portal harus membuang stale");
});

test("invalidasi membuang snapshot segar seketika", () => {
  putCachedPublicSnapshot(snapshotJadi("sebelum invalidasi"), 50_000);
  invalidatePublicSnapshotCache();
  assert.equal(getCachedPublicSnapshot(50_001), undefined);
});

test("snapshot baru menimpa yang lama", () => {
  invalidatePublicSnapshotCache();
  putCachedPublicSnapshot(snapshotJadi("lama"), 100_000);
  const baru = snapshotJadi("baru");
  putCachedPublicSnapshot(baru, 101_000);
  assert.equal(getCachedPublicSnapshot(101_001), baru);
});

test("cache gambar produk mengikuti TTL yang sama dan ikut terbuang saat invalidasi", () => {
  invalidatePublicSnapshotCache();
  const peta = { "products/iphone-13-1.jpg": "https://contoh.test/iphone.jpg" };
  putCachedPublicImageUrls(peta, 10_000);
  assert.equal(getCachedPublicImageUrls(10_000), peta);
  assert.equal(
    getCachedPublicImageUrls(10_000 + PUBLIC_SNAPSHOT_TTL_MS - 1),
    peta,
    "tepat sebelum kedaluwarsa peta gambar masih segar"
  );
  assert.equal(
    getCachedPublicImageUrls(10_000 + PUBLIC_SNAPSHOT_TTL_MS),
    undefined,
    "di batas TTL peta gambar kedaluwarsa seperti snapshot"
  );
  putCachedPublicImageUrls(peta, 20_000);
  invalidatePublicSnapshotCache();
  assert.equal(
    getCachedPublicImageUrls(20_001),
    undefined,
    "invalidasi mutasi portal harus membuang cache gambar juga"
  );
});

test("semua mutasi portal yang mengubah etalase menginvalidasi cache", async () => {
  // Daftar ini adalah seluruh penulis yang bisa mengubah isi snapshot:
  // produk (termasuk produk baru: snapshot memuat semua produk aktif, bukan
  // hanya yang punya unit), inventaris, POS, dan pengaturan toko. Tiket
  // servis tidak ada di sini karena tidak menulis inventory_units, products,
  // atau store_settings.
  const berkasWajibInvalidasi = [
    "src/lib/actions/products.ts",
    "src/lib/actions/inventory.ts",
    "src/lib/actions/pos.ts",
    "src/lib/actions/settings.ts",
  ];
  for (const berkas of berkasWajibInvalidasi) {
    const isi = await readFile(new URL(`../${berkas}`, import.meta.url), "utf8");
    assert.match(
      isi,
      /invalidatePublicSnapshotCache\(\)/,
      `${berkas} harus menginvalidasi cache snapshot publik`
    );
    assert.doesNotMatch(
      isi,
      /invalidatePublicSnapshotCache\(\);\s*invalidatePublicSnapshotCache\(\);/,
      `${berkas} tidak boleh menginvalidasi dua kali berurutan`
    );
  }
});

test("products.ts menginvalidasi di keempat mutasinya", async () => {
  const isi = await readFile(
    new URL("../src/lib/actions/products.ts", import.meta.url),
    "utf8"
  );
  const jumlah = isi.match(/invalidatePublicSnapshotCache\(\)/g) ?? [];
  assert.equal(
    jumlah.length,
    4,
    `createProduct, updateProduct, setProductActive, updateProductListing: dapat ${jumlah.length}`
  );
});

test("public.ts hanya mengisi cache dari hasil sukses", async () => {
  const isi = await readFile(
    new URL("../src/lib/actions/public.ts", import.meta.url),
    "utf8"
  );
  // putCachedPublicSnapshot hanya boleh muncul sekali, sesudah pemeriksaan
  // hasil.ok di getPublicSnapshot. Kalau kegagalan ikut masuk cache, etalase
  // mengunci halaman kosongnya sendiri selama 60 detik.
  const jumlah = isi.match(/putCachedPublicSnapshot\(/g) ?? [];
  assert.equal(jumlah.length, 1);
  const posisiHasilOk = isi.indexOf("if (!hasil.ok)");
  const posisiPut = isi.indexOf("putCachedPublicSnapshot(");
  assert.ok(
    posisiHasilOk > 0 && posisiPut > posisiHasilOk,
    "putCachedPublicSnapshot harus sesudah pemeriksaan hasil.ok"
  );
});

test("public.ts menyajikan snapshot stale saat baca gagal, tanpa menyegarkannya", async () => {
  const isi = await readFile(
    new URL("../src/lib/actions/public.ts", import.meta.url),
    "utf8"
  );
  const posisiHasilOk = isi.indexOf("if (!hasil.ok)");
  const posisiStale = isi.indexOf("getStalePublicSnapshot()");
  const posisiPut = isi.indexOf("putCachedPublicSnapshot(");
  assert.ok(
    posisiHasilOk > 0 && posisiStale > posisiHasilOk && posisiStale < posisiPut,
    "fallback stale harus berada di cabang gagal, sebelum pengisian cache segar"
  );
});
