import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import "../../globals.css";
import { PublicNavbar } from "@/components/public/navbar";
import { PublicFooter } from "@/components/public/footer";
import { LiveChatLazy } from "@/components/chat/live-chat-lazy";
import { StoreJsonLd } from "@/components/public/store-json-ld";
import { RootProviders, htmlClassDenganTema, temaGelapDariCookie, bodyClass } from "@/components/root-shell";
import { ServiceWorkerRegistrar } from "@/components/pwa/service-worker-registrar";
import { buildLayoutMetadata, isSupportedLocale } from "@/app/sitemap";
import { Locale } from "@/lib/translations";
import { headers } from "next/headers";
import { getPublicSnapshot } from "@/lib/actions/public";
import { toPublicSeed, toPublicSeedUntukRute } from "@/lib/public-seed";
import { resolvePublicSnapshotFallback } from "@/lib/public-settings-server";

/*
 * Root layout area publik. Sengaja berada di dalam [locale] supaya atribut
 * lang pada <html> bisa mengikuti bahasa halaman. Kalau root layout diletakkan
 * di atas segmen locale, semua halaman /en tetap akan dianggap berbahasa id.
 *
 * Route group (public) tidak muncul di URL, jadi /id dan /en tetap address
 * yang sama seperti sebelumnya. src/app/page.tsx yang redirect ke /id tidak
 * lagi dipakai karena src/proxy.ts sudah menangani "/" lebih dulu.
 */

/*
 * Batas durasi fungsi untuk seluruh halaman publik.
 *
 * Ditaruh di layout, bukan di tiap page, karena route segment config di layout
 * berlaku untuk semua segmen di bawahnya. Semua halaman /id dan /en dirender
 * per request dan membaca database lewat dbBatch, jadi semuanya punya risiko
 * yang sama.
 *
 * Angka 30 detik dipilih dari dua pengamatan:
 *   - Diperukur di deployment Vercel, /id butuh sekitar 1,9 detik, sedangkan
 *     halaman lain 0,1 sampai 0,3 detik. Landing paling lambat karena juga
 *     membaca produk dan unit inventaris.
 *   - dbBatch punya batas waktu internal sendiri, jadi satu request bisa
 *     ditolak setelah menunggu 10 detik ketika database sedang sibuk, bukan
 *     menggantung selamanya.
 *
 * Default Vercel Hobby hanya 10 detik. Kalau tidak dinaikkan, request yang
 * tertunda karena database lambat akan dibunuh platform tanpa sempat menulis
 * error, sehingga penyebabnya hilang. 30 detik memberi ruang untuk batas
 * internal dbBatch tanpa meminta kuota maksimum Hobby.
 */
export const maxDuration = 30;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildLayoutMetadata(locale);
}

export default async function PublicRootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const resolvedParams = await params;
  // Segmen [locale] tidak divalidasi Next.js. Tanpa cek di sini, /admin,
  // /staff, atau URL satu segmen apa pun yang tidak dikenal dilayani dengan
  // HTML beranda dan status 200, lalu ikut terindeks sebagai halaman nyata.
  // notFound() di root layout diproses sebelum response mengalir, jadi ini
  // status 404 sungguhan, bukan hanya tag noindex.
  //
  // Dua jalur yang tidak boleh ikut pecah:
  //   - "/" sudah di-redirect ke /id oleh src/proxy.ts sebelum routing.
  //   - subdomain login di-rewrite ke /id/login, yang tetap locale "id".
  // Semua <Link> di area publik memakai /${locale}/..., jadi tidak ada tautan
  // internal yang sekarang mendarat di 404.
  if (!isSupportedLocale(resolvedParams.locale)) {
    notFound();
  }
  const locale: Locale = resolvedParams.locale;

  /*
   * KEPUTUSAN: tukar render statis dengan render di server.
   *
   * Versi sebelum ini tidak punya await di sini. Etalase hanya terisi setelah
   * loadLiveData() jalan di useEffect di browser, jadi HTML yang sampai ke
   * crawler benar-benar kosong: katalog menampilkan "0 unit ada di toko", dan
   * jam buka, telepon, serta alamat toko kosong semua. Untuk etalase toko,
   * itu bukan cacat kecil, karena Google dan WhatsApp sama-sama membaca
   * halaman kosong itu.
   *
   * Yang dibayar: setiap halaman publik di bawah [locale] sekarang dirender
   * per permintaan dan tidak diprerender, jadi satu container Coolify
   * menjalankan satu query Postgres per kunjungan. Untuk toko satu
   * lokasi yang pengunjunya sedikit, itu murah, sedangkan etalase yang tidak
   * terindeks jauh lebih mahal.
   *
   * Kalau halaman publik harus statis lagi, jangan dibalik ke useEffect.
   * Yang perlu diganti adalah cara data sampai ke HTML: snapshot di-cache
   * singkat di server, misalnya 60 detik, atau ISR dengan revalidate, supaya
   * etalase tetap berisi tapi halamannya boleh diprerender. Selama
   * getPublicSnapshot masih dipanggil di jalur render, halaman tidak akan
   * menjadi statis.
   *
   * Gagal membaca tidak boleh menggagalkan halaman. toPublicSeed mengubah
   * hasil error jadi null, dan null berarti "tidak ada seed", bukan melempar
   * error, sehingga loadLiveData() tetap mencoba lagi di browser.
   */
  const snapshotResult = await getPublicSnapshot().catch(() => null);
  const temaGelap = await temaGelapDariCookie();
  // Seed dipangkas per rute awal lewat header pathname dari proxy.
  // Rute data tetap menerima snapshot utuh, rute lain hanya pengaturan
  // toko. Tanpa header (render di luar proxy) jatuh ke seed utuh.
  const pathnameAwal = (await headers()).get("x-pathname");
  const seed = pathnameAwal
    ? toPublicSeedUntukRute(snapshotResult, pathnameAwal)
    : toPublicSeed(snapshotResult);
  // Footer server menerima pengaturan dari snapshot yang sama. Bila seed
  // kosong (gagal baca atau mode demo), cadangan diturunkan dari hasil yang
  // sama tanpa percobaan snapshot kedua: bentuk kosong di mode live dan
  // data awal di mode demo, sama seperti halaman info.
  const footerSettings =
    resolvePublicSnapshotFallback(snapshotResult).storeSettings;

  // Logo merek (chip filter dan fallback katalog) adalah berkas lokal di
  // /brand/icons/*.svg, bukan dari CDN. Preconnect di bawah hanya melayani
  // mask ikon media sosial footer dari CDN Simple Icons.
  // Link preconnect manual di <head>: terbukti ter-render di HTML SSR
  // (diverifikasi lokal & produksi).
  // preconnect() react-dom TIDAK dipancarkan Next 16 di SSR, jadi tidak dipakai.
  // Foto produk tidak ikut karena lewat optimizer server Next, bukan browser.
  return (
    <html
      lang={locale}
      data-scroll-behavior="smooth"
      className={htmlClassDenganTema(temaGelap)}
      suppressHydrationWarning
    >
      <head>
        <link rel="preconnect" href="https://cdn.simpleicons.org" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://cdn.simpleicons.org" />
      </head>
      <body className={bodyClass} suppressHydrationWarning>
        <RootProviders publicSeed={seed}>
          <div className="flex min-h-[100dvh] flex-col">
            {/* Skip link: pengguna keyboard butuh jalan langsung ke konten
                tanpa menekan Tab melewati seluruh menu navbar. Muncul hanya
                saat difokuskan, jadi tata letak visual tidak berubah. */}
            <a
              href="#konten-utama"
              className="sr-only z-[60] rounded-lg bg-card px-4 py-2 text-sm font-bold text-ink focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:ring-2 focus:ring-accent"
            >
              {locale === "en" ? "Skip to main content" : "Lewati ke konten utama"}
            </a>
            <PublicNavbar locale={locale} />
            <main id="konten-utama" className="flex-1">
              {/* JSON-LD menunggu review Google dan snapshot DB. Jangan tahan
                  shell halaman yang sudah siap tampil karena isinya hanya script. */}
              <Suspense fallback={null}>
                <StoreJsonLd />
              </Suspense>
              {children}
            </main>
            <PublicFooter locale={locale} storeSettings={footerSettings} />
            <LiveChatLazy />
            <ServiceWorkerRegistrar />
          </div>
        </RootProviders>
      </body>
    </html>
  );
}
