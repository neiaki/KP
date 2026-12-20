import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { tagForUnit, toCardItem } from "../src/lib/shop.ts";
import type { InventoryUnit, Product } from "../src/types/index.ts";

/*
 * Penanda dummy (CONTOH) wajib utuh di tiga tempat sekaligus: kolom
 * is_demo pada unit, awalan IMEI sepuluh nol, dan awalan model produk
 * "CONTOH - ". Test ini mengunci ketiganya terhadap berkas migrasi
 * 20261220130000_dummy_catalogue_per_brand.sql dan terhadap kartu yang
 * dibangun toCardItem, supaya satu baris dummy yang kehilangan salah
 * satu penanda langsung gagal di CI.
 *
 * Bukti mutasi ada di dalam berkas ini sendiri (test predikat di
 * bawah): varian rusak yang IMEI-nya nol tetapi is_demo-nya false,
 * dan varian yang is_demo-nya true tetapi modelnya tanpa awalan
 * CONTOH, keduanya harus terdeteksi sebagai pelanggaran.
 */

const MIGRASI = readFileSync(
  new URL(
    "../supabase/migrations/20261220130000_dummy_catalogue_per_brand.sql",
    import.meta.url
  ),
  "utf8"
);

const DUMMY_IMEI = /^0000000000\d{5}$/;

/** Pelanggaran penanda pada satu pasangan unit + model produknya. */
function pelanggaranPenanda(
  imei: string | null,
  isDemo: boolean | undefined,
  modelName: string
): string[] {
  const pelanggaran: string[] = [];
  const modelContoh = modelName.trim().toUpperCase().startsWith("CONTOH -");
  if (imei !== null && DUMMY_IMEI.test(imei) && isDemo !== true) {
    pelanggaran.push("IMEI dummy tanpa is_demo");
  }
  if (isDemo === true && imei !== null && !DUMMY_IMEI.test(imei)) {
    pelanggaran.push("is_demo tanpa IMEI awalan nol");
  }
  if (isDemo === true && !modelContoh) {
    pelanggaran.push("unit demo di bawah model tanpa awalan CONTOH");
  }
  if (modelContoh && isDemo !== true) {
    pelanggaran.push("model CONTOH tanpa is_demo");
  }
  return pelanggaran;
}

/** Baca penanda dari teks sumber migrasi, tanpa database. */
function cekSumber(sql: string) {
  const imei = [...sql.matchAll(/'(0000000000\d{5})'/g)].map((m) => m[1]);
  const model = [...sql.matchAll(/'(CONTOH - [^']+)'/g)].map((m) => m[1]);
  const sisipanDemo = sql.match(/'available', true/g) ?? [];
  const produkNonaktif = sql.match(/'\{\}'::text\[\],\s*false/g) ?? [];
  return { imei, model, sisipanDemo, produkNonaktif };
}

function product(id: number, over: Partial<Product> = {}): Product {
  return {
    id,
    brand: "Apple",
    model_name: "CONTOH - iPhone 13 128GB",
    specs: "Midnight Black, Super Retina XDR OLED 6.1\"",
    default_price: 9_999_000,
    image_url: "/products/iphone-13-1.jpg",
    official_images: ["/products/iphone-13-1.jpg"],
    second_images: [],
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

function unit(id: number, over: Partial<InventoryUnit> = {}): InventoryUnit {
  return {
    id,
    product_id: 900,
    imei: "000000000000001",
    condition: "new",
    purchase_cost: 0,
    selling_price: 9_999_000,
    status: "available",
    created_at: "2026-01-01T00:00:00Z",
    is_demo: true,
    ...over,
  };
}

test("kartu unit dummy berlabel isDemo dan tanpa tag etalase", () => {
  const products = [product(900)];
  const units = [unit(1)];
  const card = toCardItem(units[0], products, units);
  assert.equal(card.isDemo, true, "kartu dummy wajib membawa isDemo");
  assert.equal(card.tag, undefined, "kartu dummy tidak boleh ber-tag Terlaris/Sisa 1");
  assert.equal(tagForUnit(units[0], units), undefined);
  assert.equal(card.imeiTail, "0001");
});

test("kartu unit asli tidak berlabel dummy dan tagnya tetap bekerja", () => {
  const products = [
    product(901, { brand: "Samsung", model_name: "Galaxy A55 5G 8/256GB" }),
  ];
  const units = [
    unit(2, {
      product_id: 901,
      imei: "352948110293841",
      is_demo: false,
    }),
  ];
  const card = toCardItem(units[0], products, units);
  assert.equal(card.isDemo, false);
  // Satu unit available untuk produk ini: aturan laststock lama tetap.
  assert.equal(card.tag, "laststock");
});

test("predikat penanda meloloskan baris dummy yang benar utuh", () => {
  assert.deepEqual(
    pelanggaranPenanda("000000000000001", true, "CONTOH - iPhone 13 128GB"),
    []
  );
  assert.deepEqual(
    pelanggaranPenanda("352948110293841", false, "iPhone 13 128GB"),
    []
  );
});

test("predikat penanda menolak varian yang kehilangan penanda (self-proof)", () => {
  // IMEI nol tetapi is_demo dicabut: baris ini akan lolos ke etalase
  // publik sebagai stok palsu bila tidak terdeteksi.
  assert.ok(
    pelanggaranPenanda("000000000000001", false, "CONTOH - iPhone 13 128GB").length > 0,
    "IMEI dummy tanpa is_demo harus terdeteksi"
  );
  // is_demo dicabut juga pada pemeriksaan cekSumber di bawah lewat
  // hitungan sisipan; di predikat pasangan ini tertangkap dua aturan.
  assert.ok(
    pelanggaranPenanda("352948110293841", true, "iPhone 13 128GB").length > 0,
    "unit demo tanpa IMEI nol dan tanpa model CONTOH harus terdeteksi"
  );
  assert.ok(
    pelanggaranPenanda("000000000000002", true, "iPhone 13 128GB").length > 0,
    "IMEI nol di bawah model asli harus terdeteksi"
  );
});

test("migrasi dummy: 25 IMEI unik berawalan sepuluh nol, 15 digit", () => {
  const { imei } = cekSumber(MIGRASI);
  assert.equal(imei.length, 25, "lima merek kali lima slot IMEI");
  assert.equal(new Set(imei).size, 25, "IMEI dummy wajib unik");
  for (const value of imei) {
    assert.match(value, DUMMY_IMEI);
    assert.equal(value.length, 15);
  }
});

test("migrasi dummy: lima model CONTOH, lima sisipan is_demo, lima produk nonaktif", () => {
  const { model, sisipanDemo, produkNonaktif } = cekSumber(MIGRASI);
  assert.equal(new Set(model).size, 5, "satu produk contoh per merek");
  for (const name of model) {
    assert.ok(name.startsWith("CONTOH - "), `model tanpa awalan: ${name}`);
  }
  assert.equal(
    sisipanDemo.length,
    5,
    "setiap sisipan unit contoh wajib is_demo=true"
  );
  assert.equal(
    produkNonaktif.length,
    5,
    "setiap produk contoh wajib is_active=false"
  );
});

test("migrasi dummy yang penandanya dicabut terdeteksi oleh cekSumber (mutasi)", () => {
  // Tiru penghapusan penanda pada satu merek: sisipan unit Apple
  // kembali ke is_demo=false. Hasil hitungannya harus berbeda dari
  // migrasi asli, yaitu tepat yang membuat test di atas gagal bila
  // mutasi ini dilakukan pada berkas aslinya.
  const rusak = MIGRASI.replace("'available', true", "'available', false");
  assert.notEqual(rusak, MIGRASI);
  assert.equal(cekSumber(rusak).sisipanDemo.length, 4);
  assert.notEqual(
    cekSumber(rusak).sisipanDemo.length,
    cekSumber(MIGRASI).sisipanDemo.length
  );
});

test("foto yang dirujuk migrasi dummy ada di public/products", () => {
  const fotos = [...new Set(MIGRASI.match(/'(\/products\/[^']+)'/g) ?? [])].map(
    (m) => m.slice(1, -1)
  );
  assert.ok(fotos.length > 0, "migrasi dummy wajib merujuk foto lokal");
  for (const foto of fotos) {
    assert.ok(
      existsSync(new URL(`../public${foto}`, import.meta.url)),
      `foto tidak ada di repo: ${foto}`
    );
  }
});
