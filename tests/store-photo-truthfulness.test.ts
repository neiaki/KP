import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { STORE_IMAGE_PATH, buildLocalBusinessJsonLd } from "../src/app/sitemap.ts";
import type { StoreSettings } from "../src/types/index.ts";

/*
 * Foto yang dipakai sebagai identitas toko dan sebagai iklan tidak jujur.
 *
 * Dua tempat memakai satu aset, dan keduanya pernah salah.
 *
 * STORE_IMAGE_PATH di src/app/sitemap.ts adalah image pada LocalBusiness yang
 * dipancarkan di setiap halaman publik, jadi itu foto profil yang dibaca mesin
 * pencari. about-content.tsx memakai path yang sama untuk foto di halaman
 * tentang. Keduanya memakai iphone-15-pro-2.jpg, padahal isinya tangan
 * memegang Galaxy Note yang sedang menulis lingkaran dengan S Pen, di atas
 * layar bertuliskan Circle to Search. Nama file, alt teks, dan caption sama
 * sama menyebut iPhone 15 Pro, sementara yang terlihat Samsung.
 *
 * Dulu slide hero punya kelas cacat yang sama dan lebih parah: foto
 * iphone-duo.jpg dengan caption "iPhone lipat pertama, layar dalam 7,6 inci".
 * Carousel itu sudah dihapus dari beranda (lihat bagian Hero di bawah).
 *
 * Yang bisa dijaga runner: aset yang dipilih benar-benar ada di disk, bukan
 * berkas yang audit tandai isinya tidak sesuai namanya, caption tidak
 * mengklaim hal yang tidak bisa dibuktikan, dan tidak ada slide yang
 * menjanjikan perangkat lipat dengan foto yang tidak menunjukkan engsel.
 * Pemeriksaan isi gambar tetap tugas manusia.
 *
 * Daftar banned hanya berisi aset yang benar-benar dipakai di permukaan yang
 * dimiliki test ini. Aset yang tidak dirujuk halaman mana pun sengaja tidak
 * masuk, supaya daftarnya tidak berubah jadi sekadar daftar nama file.
 */

const ASET_SALAH: Record<string, true> = {
  // Tangan memegang Galaxy Note dengan S Pen dan "Circle to Search".
  "products/iphone-15-pro-2.jpg": true,
  // Dua iPhone slab, tanpa engsel dan tanpa layar dalam.
  "products/iphone-duo.jpg": true,
  // Galaxy Note lifestyle shot, bukan Galaxy S24 Ultra.
  "products/s24-ultra-2.jpg": true,
  "products/s24-ultra-4.jpg": true,
  "products/s24-ultra-5.jpg": true,
};

const publicDir = new URL("../public/", import.meta.url);
const asetAda = (path: string) => existsSync(new URL(path, publicDir));

const aboutSource = readFileSync(
  new URL("../src/app/(public)/[locale]/about/about-content.tsx", import.meta.url),
  "utf8"
);
const landingSource = readFileSync(
  new URL("../src/app/(public)/[locale]/landing-content.tsx", import.meta.url),
  "utf8"
);
const jsonLdSource = readFileSync(
  new URL("../src/components/public/store-json-ld.tsx", import.meta.url),
  "utf8"
);

const SETTINGS = {
  id: 1,
  store_name: "At Cell",
  description_id: "Toko HP di Paku Jaya, Serpong Utara.",
  description_en: "Phone shop in Paku Jaya, Serpong Utara.",
  address: "Jl. Paku Jaya No. 1, Serpong Utara",
  phone_number: "081234567890",
  whatsapp_number: "6281234567890",
  latitude: -6.3123,
  longitude: 106.7211,
  opening_hours: "09:00-21:00",
  social_facebook: "https://facebook.com/atcell",
  social_instagram: "https://instagram.com/atcell",
  social_x: "",
  social_tiktok: "",
} as unknown as StoreSettings;

/* -------------------------------------------------------------------------- */
/* LocalBusiness                                                              */
/* -------------------------------------------------------------------------- */

const jsonLd = buildLocalBusinessJsonLd({
  origin: "https://atcell.my.id",
  settings: SETTINGS,
  reviews: null,
});

test("foto profil LocalBusiness bukan aset yang audit tandai salah", () => {
  const image = jsonLd.image;
  assert.equal(typeof image, "string", "LocalBusiness tidak punya properti image");
  const nama = String(image).split("/").pop() as string;
  assert.ok(
    !ASET_SALAH[`products/${nama}`],
    `foto profil toko menunjuk ${nama}, yang isinya tidak sesuai dengan peran dan namanya`
  );
});

test("foto profil LocalBusiness benar-benar ada di public/products", () => {
  const nama = String(jsonLd.image).split("/").pop() as string;
  assert.ok(nama, "image LocalBusiness tidak berakhir dengan nama berkas");
  assert.ok(
    asetAda(`products/${nama}`),
    `public/products/${nama} tidak ada, jadi image LocalBusiness menunjuk berkas hantu`
  );
});

test("image LocalBusiness memakai default STORE_IMAGE_PATH", () => {
  // store-json-ld.tsx relies on the default. Kalau default itu tidak terpakai,
  // image di structured data bisa diam-diam menunjuk aset lain.
  assert.match(jsonLdSource, /STORE_IMAGE_PATH/);
  assert.equal(
    String(jsonLd.image),
    `https://atcell.my.id/${STORE_IMAGE_PATH}`,
    "image LocalBusiness harus memakai default STORE_IMAGE_PATH"
  );
});

/* -------------------------------------------------------------------------- */
/* Halaman tentang                                                            */
/* -------------------------------------------------------------------------- */

/** Path aset yang dikunci halaman tentang. */
function asetTentang(): string {
  const m = aboutSource.match(/const\s+STORE_PHOTO\s*=\s*"([^"]+)"/);
  assert.ok(m, "halaman tentang tidak punya konstanta STORE_PHOTO");
  return m[1] as string;
}

test("halaman tentang memakai aset yang sama dengan foto profil LocalBusiness", () => {
  // Dua permukaan ini menunjuk aset yang sama. Kalau satu berganti dan yang
  // tidak, toko punya dua identitas foto yang berbeda tanpa disadari.
  assert.equal(asetTentang(), STORE_IMAGE_PATH);
});

test("halaman tentang tidak memakai aset yang audit tandai salah", () => {
  assert.ok(
    !ASET_SALAH[asetTentang()],
    `halaman tentang memakai ${asetTentang()}, yang isinya tidak sesuai dengan caption dan namanya`
  );
});

test("foto halaman tentang benar-benar ada di public/products", () => {
  assert.ok(asetAda(asetTentang()), `public/${asetTentang()} tidak ada`);
});

test("caption halaman tentang tidak mengklaim foto itu diambil di konter", () => {
  // Foto di public/products bukan foto interiors. Mem|caption-nya sebagai
  // unit display di konter adalah klaim yang tidak bisa dibuktikan, jadi
  // caption hanya boleh menyebut produk yang memang dijual toko.
  const caption = aboutSource.match(/<figcaption[\s\S]*?<\/figcaption>/)?.[0] ?? "";
  assert.ok(caption.length > 0, "figcaption halaman tentang tidak ditemukan");
  assert.doesNotMatch(
    caption,
    /display/i,
    "caption masih mengklaim foto itu unit display di konter"
  );
  // Caption harus menyebut model yang sama dengan nama berkas fotonya, di
  // KEDUA cabang bahasa. Kalau hanya satu cabang dicek, mengganti teks di
  // cabang yang lain lolos tanpa terdeteksi.
  const model = asetTentang().match(/iphone-(\d+)/i)?.[1];
  assert.ok(model, `nama aset ${asetTentang()} tidak menyebut model yang bisa dicocokkan`);
  const cabang = [
    ...caption.matchAll(/locale === "en"\s*\?\s*"([^"]*)"\s*:\s*"([^"]*)"/g),
  ].flatMap((m) => [m[1] as string, m[2] as string]);
  assert.equal(cabang.length, 2, `harus ada dua caption (id dan en), ketemu ${cabang.length}`);
  for (const teks of cabang) {
    assert.match(
      teks,
      new RegExp(`iphone ?${model}\\b`, "i"),
      `caption tidak menyebut ${model} sesuai berkas ${asetTentang()}: ${teks}`
    );
  }
});

/* -------------------------------------------------------------------------- */
/* Hero beranda                                                               */
/* -------------------------------------------------------------------------- */

/*
 * Hero dulu carousel berisi model masa depan (iPhone 18 Pro, Galaxy S26,
 * Z Fold 8, Z Flip 8) beserta tanggal rilis yang tidak bisa dibeli
 * pengunjung hari itu. Keputusan redesign menggantinya dengan panel stok
 * nyata: foto hero adalah foto unit tersedia pertama dari data live, jadi
 * tidak ada daftar path manual yang bisa meleset dari isi berkasnya.
 * Test di bawah mengunci dua hal itu supaya carousel spekulatif tidak
 * kembali tanpa keputusan sadar.
 */

test("hero tidak lagi memakai carousel slide spekulatif", () => {
  assert.doesNotMatch(
    landingSource,
    /curatedSlides|HeroCarousel|heroSlides/,
    "landing-content.tsx masih memakai carousel hero lama"
  );
  assert.doesNotMatch(
    landingSource,
    /iphone-18-pro|galaxy-s26|galaxy-z-fold-8|galaxy-z-flip-8/,
    "hero masih menampilkan model masa depan yang tidak dijual hari ini"
  );
});

test("foto hero berasal dari unit tersedia hasil kurasi data live", () => {
  assert.match(
    landingSource,
    /pickCuratedItems\(availableItems, 4\)/,
    "kurasi hero harus berasal dari unit tersedia, bukan daftar manual"
  );
  assert.match(
    landingSource,
    /featuredItem\.images\[0\]/,
    "foto hero harus foto unit pilihan pertama dari data"
  );
});