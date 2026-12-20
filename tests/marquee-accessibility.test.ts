import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

/*
 * Pemilik secara eksplisit memilih era A (4163123, 25 Okt 2026), jadi
 * keputusan lama yang meniadakan marquee berjalan diganti dengan
 * sengaja: strip merek dan ulasan kembali berjalan sebagai marquee,
 * daftarnya digandakan untuk loop, dan carousel hero kembali ada.
 * Test ini mengunci kontrak era A sesuai implementasi nyatanya.
 *
 * Catatan aksesibilitas yang jujur: komponen era A TIDAK punya tombol
 * jeda (tidak ada MarqueePauseButton). Jeda yang tersedia hanya
 * `group-hover:[animation-play-state:paused]` (pointer di atas strip)
 * dan `motion-reduce:animate-none`, ditambah CSS global di bawah yang
 * mematikan animasi untuk pengguna yang meminta reduced motion.
 * Pengguna keyboard tidak punya kontrol jeda pada dua marquee itu;
 * asersi di bawah mencerminkan keadaan itu apa adanya, bukan
 * mengarang tombol yang tidak ada di kode.
 */

const baca = (path: string) =>
  readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("strip merek berjalan era A: loop digandakan, jeda hover, tanpa tombol jeda", async () => {
  const sumber = await baca("src/components/public/brand-marquee.tsx");
  assert.match(
    sumber,
    /animate-\[brand-marquee_32s_linear_infinite\]/,
    "strip merek harus beranimasi marquee brand-marquee 32 detik"
  );
  assert.match(
    sumber,
    /group-hover:\[animation-play-state:paused\]/,
    "strip merek hanya bisa dijeda dengan hover pointer, sesuai implementasi era A"
  );
  assert.match(
    sumber,
    /motion-reduce:animate-none/,
    "strip merek harus berhenti untuk pengguna reduced-motion"
  );
  assert.match(
    sumber,
    /onSelect\(active \? "all" : b\)/,
    "klik merek harus memfilter etalase beranda lewat onSelect, bukan menaut ke katalog"
  );
  assert.match(
    sumber,
    /aria-label=\{copy === 0 \?/,
    "salinan pertama tiap merek harus punya aria-label Filter"
  );
  assert.match(
    sumber,
    /aria-hidden=\{copy > 0\}/,
    "salinan ganda untuk loop harus disembunyikan dari teknologi bantuan"
  );
  assert.match(sumber, /aria-pressed=\{copy === 0 \? active : undefined\}/, "tombol merek aktif harus menandai aria-pressed");
  assert.doesNotMatch(
    sumber,
    /MarqueePauseButton|catalog\?brand=/,
    "komponen era A tidak punya tombol jeda dan tidak menaut ke katalog terfilter"
  );
});

test("ulasan berjalan sebagai marquee era A: daftar digandakan, jeda hover, tanpa tombol jeda", async () => {
  const sumber = await baca("src/components/public/reviews-section.tsx");
  assert.match(
    sumber,
    /animate-\[review-marquee_30s_linear_infinite\]/,
    "ulasan harus beranimasi marquee review-marquee 30 detik"
  );
  assert.match(
    sumber,
    /group-hover:\[animation-play-state:paused\]/,
    "ulasan hanya bisa dijeda dengan hover pointer, sesuai implementasi era A"
  );
  assert.match(
    sumber,
    /motion-reduce:animate-none/,
    "ulasan harus berhenti untuk pengguna reduced-motion"
  );
  assert.match(
    sumber,
    /\[\.\.\.list, \.\.\.list\]/,
    "daftar ulasan harus digandakan supaya loop marquee mulus"
  );
  assert.match(
    sumber,
    /role="region"[\s\S]*?aria-label=\{locale === "en" \? "Customer reviews" : "Ulasan pelanggan"\}/,
    "marquee ulasan harus menjadi region berlabel Ulasan pelanggan"
  );
  assert.doesNotMatch(
    sumber,
    /MarqueePauseButton/,
    "komponen era A tidak punya tombol jeda pada marquee ulasan"
  );
});

test("carousel hero era A ada dengan kontrol berlabel dan keyframes marquee terpakai", async () => {
  const root = new URL("../", import.meta.url);
  assert.equal(
    existsSync(new URL("src/components/public/hero-carousel.tsx", root)),
    true,
    "carousel hero era A harus ada dan dipakai landing"
  );
  assert.equal(
    existsSync(new URL("src/components/public/brand-marquee.tsx", root)),
    true,
    "strip merek era A harus ada"
  );
  assert.equal(
    existsSync(new URL("src/components/public/reviews-section.tsx", root)),
    true,
    "section ulasan era A harus ada"
  );
  assert.equal(
    existsSync(new URL("src/components/public/marquee-pause-button.tsx", root)),
    false,
    "komponen era A tidak memakai komponen tombol jeda terpisah"
  );
  const hero = await baca("src/components/public/hero-carousel.tsx");
  assert.match(hero, /aria-roledescription="carousel"/, "hero harus mengumumkan dirinya sebagai carousel");
  assert.match(
    hero,
    /aria-label=\{locale === "en" \? "Previous" : "Sebelumnya"\}/,
    "tombol sebelumnya harus berlabel"
  );
  assert.match(
    hero,
    /aria-label=\{locale === "en" \? "Next" : "Berikutnya"\}/,
    "tombol berikutnya harus berlabel"
  );
  assert.match(
    hero,
    /aria-label=\{locale === "en" \? "Choose slide" : "Pilih slide"\}/,
    "grup dots slide harus berlabel"
  );
  assert.match(hero, /"ArrowLeft"/, "panah kiri keyboard harus menggeser slide");
  assert.match(hero, /"ArrowRight"/, "panah kanan keyboard harus menggeser slide");
  assert.match(
    hero,
    /matchMedia\("\(prefers-reduced-motion: reduce\)"\)/,
    "autoplay hero harus menghormati prefers-reduced-motion"
  );
  const css = await baca("src/app/globals.css");
  assert.match(css, /@keyframes brand-marquee/, "keyframes brand-marquee harus ada untuk strip merek era A");
  assert.match(css, /@keyframes review-marquee/, "keyframes review-marquee harus ada untuk ulasan era A");
  assert.doesNotMatch(css, /fade-swap/, "animasi fade-swap lama tidak boleh kembali tanpa dipakai");
});

test("CSS global mematikan animasi dan transisi di prefers-reduced-motion", async () => {
  const css = await baca("src/app/globals.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /animation-duration:\s*0\.01ms\s*!important/);
  assert.match(css, /transition-duration:\s*0\.01ms\s*!important/);
});
