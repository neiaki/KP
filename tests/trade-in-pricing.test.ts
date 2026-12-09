import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTradeInOptions,
  defaultTradeInOptions,
  estimateTradeIn,
  resolveTradeInOptions,
  storageFactorFor,
  DEFAULT_TRADE_IN_RULES,
} from "../src/lib/trade-in-pricing.ts";

/*
 * Penjaga perilaku taksiran tukar tambah setelah daftar model dan
 * harga dasarnya pindah dari hardcode ke katalog produk.
 */

// Hitungan manual dari rumus lama: basis 5.500.000 (iPhone 12),
// storage 128 faktor 1, kondisi mulus semua, baterai 85%, box ada
// bonus 0.05: 5.500.000 * 1.05 = 5.775.000, dibulatkan ke 50.000
// terdekat menjadi 5.800.000.
const inputBagus = {
  basePrice: 5_500_000,
  storageGb: 128,
  screenCondition: "good" as const,
  bodyCondition: "flawless" as const,
  batteryHealth: 85,
  biometricWorks: true,
  cameraWorks: true,
  boxIncluded: true,
};

test("taksiran kondisi bagus sama dengan rumus hardcode lama", () => {
  assert.equal(estimateTradeIn(inputBagus), 5_800_000);
});

test("penalti kondisi berat jatuh ke minimum", () => {
  const hasil = estimateTradeIn({
    basePrice: 3_500_000,
    storageGb: 64,
    screenCondition: "cracked",
    bodyCondition: "heavy_wear",
    batteryHealth: 70,
    biometricWorks: false,
    cameraWorks: false,
    boxIncluded: false,
  });
  assert.equal(hasil, DEFAULT_TRADE_IN_RULES.minEstimate);
});

test("faktor storage mengikuti pita lama", () => {
  assert.equal(storageFactorFor(1024), 1.3);
  assert.equal(storageFactorFor(512), 1.2);
  assert.equal(storageFactorFor(256), 1.1);
  assert.equal(storageFactorFor(128), 1);
  assert.equal(storageFactorFor(64), 0.9);
});

test("pilihan model dibangun dari katalog dengan harga acuan", () => {
  const opsi = buildTradeInOptions([
    { brand: "Apple", model_name: "iPhone 15", default_price: 12_000_000 },
    { brand: "Samsung", model_name: "Galaxy S24", default_price: 0 },
    { brand: "Xiaomi", model_name: "Redmi Note 13", default_price: 2_000_000, trade_in_enabled: false },
    { brand: "Oppo", model_name: "Reno 12", default_price: 9_000_000, trade_in_price_idr: 2_500_000 },
    { brand: "Apple", model_name: "iPhone 15", default_price: 11_000_000 },
  ]);
  assert.deepEqual(
    opsi.map((o) => [o.value, o.basePrice]),
    [
      ["Apple iPhone 15", 12_000_000],
      ["Oppo Reno 12", 2_500_000],
    ]
  );
});

test("katalog kosong jatuh ke daftar bawaan lama persis", () => {
  const opsi = resolveTradeInOptions([]);
  assert.equal(opsi.length, defaultTradeInOptions().length);
  const iPhone12 = opsi.find((o) => o.value === "iPhone 12");
  assert.equal(iPhone12?.basePrice, 5_500_000);
  assert.deepEqual(iPhone12?.storages, [64, 128, 256, 512]);
});
