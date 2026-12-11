import test from "node:test";
import assert from "node:assert/strict";
import { pickCuratedItems } from "../src/lib/shop.ts";
import type { ProductCardItem } from "../src/components/public/product-card.tsx";

/*
 * Kurasi beranda memilih unit dari daftar yang sudah lolos sellableUnits.
 * Test ini mengunci tiga hal: second termurah selalu slot pertama (harga
 * hero harus cocok dengan kartu pertamanya), unit yang sama tidak pernah
 * terpilih dua kali walau memenuhi dua sinyal, dan daftar kosong atau
 * limit nol menghasilkan kurasi kosong tanpa melempar.
 */

function item(
  unitId: number,
  overrides: Partial<ProductCardItem> = {}
): ProductCardItem {
  return {
    unitId,
    brand: "Samsung",
    modelName: `Galaxy ${unitId}`,
    specs: "",
    images: [],
    condition: "new",
    price: 1_000_000 * unitId,
    monthly: 0,
    imeiTail: "0000",
    created_at: `2026-01-${String(unitId).padStart(2, "0")}T00:00:00.000Z`,
    ...overrides,
  };
}

test("second termurah menjadi pilihan pertama, lalu terlaris dan sisa satu", () => {
  const items = [
    item(1, { condition: "second", price: 3_000_000 }),
    item(2, { condition: "second", price: 2_000_000 }),
    item(3, { price: 9_000_000, tag: "bestseller" }),
    item(4, { price: 8_000_000, tag: "laststock" }),
    item(5, { price: 7_000_000 }),
  ];
  const picks = pickCuratedItems(items);
  assert.deepEqual(
    picks.map((p) => p.unitId),
    [2, 3, 4, 5],
    "urutan kurasi: second termurah, terlaris, sisa satu, baru termurah"
  );
});

test("unit yang memenuhi dua sinyal tidak terpilih dua kali", () => {
  const items = [
    item(1, { condition: "second", price: 1_000_000, tag: "bestseller" }),
    item(2, { condition: "second", price: 2_000_000 }),
    item(3, { price: 3_000_000 }),
  ];
  const picks = pickCuratedItems(items);
  const ids = picks.map((p) => p.unitId);
  assert.equal(new Set(ids).size, ids.length, "tidak boleh ada unit duplikat");
  assert.equal(ids[0], 1, "second termurah tetap pertama walau juga terlaris");
});

test("tanpa unit second, kurasi jatuh ke termurah yang ada", () => {
  const items = [item(1, { price: 5_000_000 }), item(2, { price: 4_000_000 })];
  const picks = pickCuratedItems(items);
  assert.equal(picks[0]?.unitId, 2);
});

test("daftar kosong dan limit nol menghasilkan kurasi kosong", () => {
  assert.deepEqual(pickCuratedItems([]), []);
  assert.deepEqual(pickCuratedItems([item(1)], 0), []);
});

test("limit membatasi jumlah pilihan", () => {
  const items = [item(1), item(2), item(3), item(4), item(5)];
  assert.equal(pickCuratedItems(items, 3).length, 3);
});
