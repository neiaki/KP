import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * Skeleton dashboard harus menunggu mounted DAN hidrasi selesai.
 * mounted sendiri tidak cukup: snapshot pertama (live) atau hidrasi
 * localStorage (demo) bisa selesai setelah render pertama, dan gerbang
 * hanya pada mounted akan menampilkan angka nol bawaan sesaat.
 */

const dashboard = readFileSync(
  new URL("../src/app/(portal)/portal/dashboard/page.tsx", import.meta.url),
  "utf8"
);

test("dashboard mengambil isHydrating dari store", () => {
  assert.match(dashboard, /const \{[\s\S]*?\bisHydrating\b[\s\S]*?\} = useStore\(\)/);
});

test("dashboard menggerbang skeleton pada mounted dan isHydrating", () => {
  assert.match(dashboard, /\bif \(!mounted \|\| isHydrating\) \{/);
});
