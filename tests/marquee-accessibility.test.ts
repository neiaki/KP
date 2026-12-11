import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/*
 * Beranda sekarang tidak memakai marquee berjalan. Strip merek menjadi
 * daftar tautan statis ke katalog, dan ulasan menjadi grid statis, jadi
 * tidak ada animasi endless yang butuh tombol jeda, tidak ada daftar yang
 * digandakan untuk loop, dan tidak ada konten yang bergerak tanpa kendali
 * pengguna. Test ini mengunci keputusan itu: kalau marquee berjalan
 * kembali ke salah satu komponen, test gagal dan keputusan harus diambil
 * ulang secara sadar, bukan tidak sengaja.
 *
 * Yang tetap dijaga dari versi sebelumnya: CSS global tetap mematikan
 * animasi untuk pengguna yang meminta reduced motion. Komponen tombol
 * jeda dan carousel hero lama sudah dihapus karena tidak ada pemakai lagi;
 * test terakhir di bawah mengunci ketiadaannya supaya kode mati itu tidak
 * kembali tanpa pemakai.
 */

const baca = (path: string) =>
  readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("strip merek adalah tautan katalog statis, bukan marquee berjalan", async () => {
  const sumber = await baca("src/components/public/brand-marquee.tsx");
  assert.match(sumber, /catalog\?brand=/, "merek harus menaut ke katalog terfilter");
  assert.doesNotMatch(sumber, /animate-\[/, "strip merek tidak boleh beranimasi berjalan");
  assert.doesNotMatch(sumber, /MarqueePauseButton/, "tanpa animasi tidak perlu tombol jeda");
});

test("ulasan adalah grid statis tanpa daftar ganda", async () => {
  const sumber = await baca("src/components/public/reviews-section.tsx");
  assert.match(sumber, /list\.slice\(0, 4\)/, "ulasan menampilkan irisan tetap, bukan daftar ganda");
  assert.doesNotMatch(sumber, /animate-\[/, "ulasan tidak boleh beranimasi berjalan");
  assert.doesNotMatch(sumber, /\[\.\.\.list, \.\.\.list\]/, "daftar ulasan tidak boleh digandakan");
});

test("komponen marquee lama dan carousel hero sudah dihapus", async () => {
  const { existsSync } = await import("node:fs");
  const root = new URL("../", import.meta.url);
  assert.equal(
    existsSync(new URL("src/components/public/marquee-pause-button.tsx", root)),
    false,
    "tombol jeda marquee tidak punya pemakai lagi dan harus tetap terhapus"
  );
  assert.equal(
    existsSync(new URL("src/components/public/hero-carousel.tsx", root)),
    false,
    "carousel hero lama tidak punya pemakai lagi dan harus tetap terhapus"
  );
  const css = await baca("src/app/globals.css");
  assert.doesNotMatch(css, /@keyframes (brand|review)-marquee/, "keyframes marquee tidak boleh kembali tanpa dipakai");
  assert.doesNotMatch(css, /fade-swap/, "animasi fade-swap lama tidak boleh kembali tanpa dipakai");
});

test("CSS global mematikan animasi dan transisi di prefers-reduced-motion", async () => {
  const css = await baca("src/app/globals.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /animation-duration:\s*0\.01ms\s*!important/);
  assert.match(css, /transition-duration:\s*0\.01ms\s*!important/);
});
