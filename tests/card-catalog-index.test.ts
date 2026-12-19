import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCardCatalog,
  tagForUnit,
  toCardItem,
  toCardItemFromCatalog,
} from "../src/lib/shop.ts";
import type { InventoryUnit, Product } from "../src/types/index.ts";

/*
 * Indeks kartu katalog adalah optimasi, bukan aturan baru.
 *
 * Yang dikunci di sini adalah kesetaraan perilaku yang terlihat pengguna:
 * kartu dari indeks harus sama persis dengan kartu dari toCardItem lama
 * untuk unit yang sama, termasuk tag bestseller saat dua produk seri
 * jumlah terjualnya dan produk pertama dalam urutan daftar yang menang,
 * tag laststock saat sisa satu unit available, foto second yang
 * dipangkas, dan unit trade-in tanpa katalog yang tidak pernah dapat tag.
 * Tanpa test ini, perombakan urutan pemindaian bisa diam-diam membalik
 * pemenang seri atau membocorkan array foto antar kartu.
 */

function product(id: number, over: Partial<Product> = {}): Product {
  return {
    id,
    brand: "Samsung",
    model_name: `Galaxy Seri ${id}`,
    specs: "RAM 8/128GB",
    default_price: 4_000_000,
    image_url: `https://cdn.example.com/p${id}/main.jpg`,
    official_images: [` https://cdn.example.com/p${id}/a.jpg `],
    second_images: [`https://cdn.example.com/p${id}/second.jpg`],
    created_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

function unit(id: number, over: Partial<InventoryUnit> = {}): InventoryUnit {
  return {
    id,
    product_id: 1,
    imei: `****${String(id).padStart(4, "0")}`,
    condition: "second",
    purchase_cost: 0,
    selling_price: 2_000_000 + id * 1000,
    status: "available",
    created_at: "2026-02-01T00:00:00Z",
    ...over,
  };
}

test("kartu dari indeks sama persis dengan kartu lama untuk semua unit", () => {
  const products = [product(7), product(3), product(9)];
  const units: InventoryUnit[] = [
    // Dua produk seri dua unit sold. Produk 7 terlihat lebih dulu.
    unit(1, { product_id: 7, status: "sold" }),
    unit(2, { product_id: 3, status: "sold" }),
    unit(3, { product_id: 7, status: "sold" }),
    unit(4, { product_id: 3, status: "sold" }),
    unit(5, { product_id: 7 }),
    unit(6, { product_id: 3 }),
    unit(7, { product_id: 9 }),
    unit(8, { product_id: null, trade_in_model: "HP Lama" }),
    unit(9, { product_id: 9, condition: "new" }),
  ];
  const catalog = buildCardCatalog(products, units);
  for (const u of units) {
    assert.deepEqual(
      toCardItemFromCatalog(u, catalog),
      toCardItem(u, products, units),
      `kartu unit ${u.id} harus identik`
    );
    assert.equal(
      toCardItemFromCatalog(u, catalog).tag,
      tagForUnit(u, units),
      `tag unit ${u.id} harus sama dengan tagForUnit`
    );
  }
});

test("seri bestseller dimenangkan produk yang terlihat pertama", () => {
  const products = [product(7), product(3)];
  const units: InventoryUnit[] = [
    unit(1, { product_id: 7, status: "sold" }),
    unit(2, { product_id: 3, status: "sold" }),
    unit(3, { product_id: 7, status: "sold" }),
    unit(4, { product_id: 3, status: "sold" }),
    unit(5, { product_id: 7 }),
    unit(6, { product_id: 3 }),
  ];
  const catalog = buildCardCatalog(products, units);
  // Produk 7 menang seri bestseller atas produk 3. Unit produk 3 juga
  // sisa satu available, jadi ia jatuh ke laststock, bukan tanpa tag.
  assert.equal(toCardItemFromCatalog(units[4], catalog).tag, "bestseller");
  assert.equal(toCardItemFromCatalog(units[5], catalog).tag, "laststock");
});

test("indeks kosong tidak memberi tag dan kartu tanpa produk tetap jalan", () => {
  const catalog = buildCardCatalog([], []);
  const u = unit(1, { product_id: null });
  const card = toCardItemFromCatalog(u, catalog);
  assert.equal(card.tag, undefined);
  assert.equal(card.brand, "HP");
  assert.deepEqual(card.images, []);
});
