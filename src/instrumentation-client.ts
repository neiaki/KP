/*
 * Inisialisasi Sentry untuk sisi browser.
 *
 * Next.js memuat berkas ini otomatis sebelum hydration, jadi SDK terpasang
 * lebih dulu dari komponen mana pun. Ini yang membuat error yang terjadi
 * selama render pertama ikut tercatat, bukan hanya yang muncul setelah user
 * sudah berinteraksi.
 *
 * Berbeda dengan src/instrumentation.ts, berkas ini memakai prefix
 * NEXT_PUBLIC_. Itu wajib: DSN memang berakhir di dalam HTML yang dikirim ke
 * browser, dan nilainya bukan rahasia. Yang berbahaya adalah DSN paired
 * dengan Sentry Auth Token, dan token itu hanya dipakai di server lewat
 * sentry-cli saat sourcemap diunggah, tidak pernah di NEXT_PUBLIC_.
 *
 * Kalau DSN kosong, Sentry.init dilewati dan tidak ada request yang keluar.
 * Demo lokal tetap jalan tanpa overhead.
 */

// Ekstensi .ts eksplisit, sama seperti src/lib/login-redirect.ts dan
// src/db/client.ts: runner test node tidak bisa resolve alias "@/".
import { sentryRelease } from "./lib/sentry-release.ts";
import { isSentryDsn } from "./lib/sentry-dsn.ts";

/** Samarkan pola data pelanggan di teks bebas; pola sama dengan scrub breadcrumb server. */
function samarkanPolaSensitif(teks: string): string {
  return teks
    .replace(/\bSRV-\d{8}-[0-9A-Za-z]{4,8}\b/g, "[KODE-TIKET]")
    .replace(/\b\d{15}\b/g, "[IMEI]")
    .replace(/(\+?62|0)[\s-]?8\d{1,2}[\s-]?\d{3,4}[\s-]?\d{3,4}/g, "[TELEPON]");
}

/**
 * Samarkan pola sensitif pada nilai apa pun secara rekursif dangkal
 * (string/object/array, sampai kedalaman yang diberikan). Dipakai bersama
 * beforeBreadcrumb (data breadcrumb) dan beforeSend (event.extra) supaya
 * keduanya tidak bisa berbeda: Error diganti nama+pesan tersamar tanpa
 * stack atau properti tambahannya, array/object di luar kedalaman
 * diganti penanda isi, nilai non-teks lain dibiarkan untuk diagnosa.
 */
function samarkanNilaiSensitif(nilai: unknown, kedalaman: number): unknown {
  if (typeof nilai === "string") return samarkanPolaSensitif(nilai);
  if (nilai instanceof Error) {
    return `${nilai.name}: ${samarkanPolaSensitif(nilai.message)}`;
  }
  if (Array.isArray(nilai)) {
    return kedalaman > 0
      ? nilai.map((item) => samarkanNilaiSensitif(item, kedalaman - 1))
      : nilai.map(() => "[ISI]");
  }
  if (nilai && typeof nilai === "object" && kedalaman > 0) {
    return Object.fromEntries(
      Object.entries(nilai as Record<string, unknown>).map(([k, v]) => [
        k,
        samarkanNilaiSensitif(v, kedalaman - 1),
      ])
    );
  }
  return nilai;
}

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (isSentryDsn(dsn)) {
  /*
   * SDK dimuat dinamis dan ditunda sesaat, bukan impor statis. Impor statis
   * menaruh seluruh bundle Sentry browser ke chunk utama setiap halaman,
   * termasuk halaman teks yang tidak pernah error. Dengan import() dinamis,
   * chunk itu menjadi chunk async yang tidak menghambat hidrasi pertama, dan
   * penundaan 1500ms memberi halaman waktu menampilkan etalase lebih dulu.
   * Harga yang dibayar: galat yang terjadi selama jendela penundaan itu
   * belum tercatat di Sentry. Itu ditukar dengan kecepatan tampil halaman
   * publik, yang jauh lebih sering dilihat pengunjung daripada galat
   * hidrasi sedetik pertama.
   */
  const muatSentry = () =>
    import("@sentry/nextjs").then((Sentry) => {
      Sentry.init({
    dsn,
    environment:
      process.env.NODE_ENV === "production" ? "production" : "development",
    release: sentryRelease() ?? undefined,

    /*
     * Replay DIMATIKAN TOTAL, termasuk rekaman yang dipicu galat.
     *
     * Perekam replay Sentry berjalan di browser: rrweb merekam DOM di
     * komputer pelanggan, jadi rekamannya tidak pernah melewati beforeSend
     * server di src/instrumentation.ts, dan beforeSend client di bawah ini
     * sengaja tidak menyaring nilai apa pun. Tidak ada tempat di berkas ini
     * yang bisa menutupi isi rekaman setelah terekam.
     *
     * Isi halaman portal memang data pelanggan pihak ketiga. Nama, nomor
     * telepon, IMEI, kode tiket, dan nomor nota tampil apa adanya di
     * /portal/pos, /portal/service, dan /portal/account. Layar kasir dan layar
     * servis adalah tempat paling buruk di seluruh aplikasi ini untuk
     * menyalakan perekam DOM. masking bawaan Sentry hanya menutupi nilai
     * input form, bukan teks yang sudah ter-render di halaman, jadi tidak ada
     * setelan masking yang akan menyelamatkan ini.
     *
     * Sinyal galatnya tetap utuh: captureException di src/app/error.tsx dan
     * src/app/global-error.tsx tidak bergantung pada replay, dan stack trace
     * tetap terkirim seperti sebelumnya. Yang hilang hanya rekaman layar,
     * yang nilainya tidak sebanding risikonya. Kalau replay nanti benar-benar
     * dibutuhkan, syaratnya halaman tanpa data pelanggan yang bisa direkam
     * secara terpisah, bukan merekam portal.
     */
    dataCollection: { urlQueryParams: false, userInfo: false },
    replaysOnErrorSampleRate: 0,
    replaysSessionSampleRate: 0,

    // Tracing performance dimatikan, sama seperti di sisi server. Website
    // toko tidak butuh distributed tracing, dan mengisinya membuat kuota
    // event habis sebelum error yang sebenarnya terlihat.
    tracesSampleRate: 0,

    /*
     * Buang query string dari breadcrumb sebelum terkirim.
     *
     * Breadcrumb dari browser menyimpan URL apa adanya, dan pada SDK v11
     * tidak ada opsi pengumpulan data yang menyaringnya di sisi browser
     * (penyaringan query string hanya dipasang di server). Halaman lacak
     * publik memanggil /id/tracking?ticket=SRV-..., jadi tanpa ini kode
     * tiket yang bisa membuka lacakan tanpa login ikut terkirim pada setiap
     * navigasi atau fetch yang tercatat, dan kode itu sendiri bobotnya
     * cukup untuk dibaca tebak.
     *
     * Kategori breadcrumb yang benar diverifikasi terhadap SDK yang
     * terpasang, bukan ditebak. @sentry/browser v11 menghasilkan:
     *   - "xhr"         XMLHttpRequest, URL di data.url
     *   - "fetch"       fetch(), URL di data.url
     *   - "navigation"  history.pushState/replaceState, yang juga dipakai
     *                  Next.js router. URL di data.from dan data.to, dan
     *                  keduanya sudah termasuk search string.
     * Nilai "http" itu TYPE, bukan category. Memakai "http" di sini membuat
     * filter ini tidak pernah menyentuh satu pun breadcrumb, yaitu kebocoran
     * yang tidak terlihat karena tidak memunculkan error apa pun.
     *
     * Navigasi ikut dicoret karena halaman lacak dipanggil lewat
     * router.push, dan dari situ kode tiket masuk ke data.to. Tanpa ini,
     * setiap pengunjung yang membuka halaman lacak langsung mencatat kodenya.
     *
     * Hook-nya beforeBreadcrumb, bukan beforeSend: beforeSend menerima satu
     * event lengkap beserta semua breadcrumb-nya, dan menyaring di sana
     * berarti menyalin logika ini ke dua tempat.
     */
    beforeBreadcrumb(breadcrumb) {
      // Dipotong di "?" atau "#": bagian setelahnya tidak pernah berguna
      // untuk diagnosa dan bisa memuat kode tiket.
      const potong = (v: unknown) =>
        typeof v === "string" ? v.split(/[?#]/, 1)[0] : v;

      if (breadcrumb.category === "fetch" || breadcrumb.category === "xhr") {
        const data = breadcrumb.data;
        if (!data || typeof data.url !== "string") return breadcrumb;
        return { ...breadcrumb, data: { ...data, url: potong(data.url) } };
      }

      if (breadcrumb.category === "navigation") {
        const data = breadcrumb.data;
        if (!data) return breadcrumb;
        return { ...breadcrumb, data: { ...data, from: potong(data.from), to: potong(data.to) } };
      }

      // Kategori lain, termasuk console: pesan dan nilai data bisa memuat
      // IMEI, nomor telepon, atau kode tiket dari argumen log. Samarkan
      // polanya di tempat, bukan membuang breadcrumb yang masih berguna.
      const pesan =
        typeof breadcrumb.message === "string"
          ? samarkanPolaSensitif(breadcrumb.message)
          : breadcrumb.message;
      // Argumen console mentah hidup di data.arguments (array) dan Error
      // membawa message/stack/properti sendiri, jadi menyaring hanya string
      // tingkat atas melewatkan keduanya. Samarkan rekursif sampai
      // kedalaman tiga (samarkanNilaiSensitif, dipakai juga beforeSend).
      const dataMentah = breadcrumb.data as Record<string, unknown> | undefined;
      const data =
        dataMentah && typeof dataMentah === "object"
          ? Object.fromEntries(
              Object.entries(dataMentah).map(([kunci, isi]) => [
                kunci,
                samarkanNilaiSensitif(isi, 3),
              ])
            )
          : breadcrumb.data;
      return { ...breadcrumb, message: pesan, data };
    },

    /*
     * Buang sumber daya yang bukan milik aplikasi. Tanpa ini, satu request
     * ke domain pihak ketiga yang gagal akan muncul sebagai galat di
     * dashboard padahal tidak ada yang bisa diperbaiki dari sisi At Cell.
     */
    ignoreErrors: [
      // Ekstensi browser menyuntik error, di luar kendali aplikasi.
      "ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications",
      // Gagal memuat aset pihak ketiga, bukan galat aplikasi.
      "Load failed",
      "Failed to load resource",
      "Loading failed for the <img>",
      // Fetch yang dibatalkan saat pindah halaman, normal.
      "AbortError",
      "The operation was aborted",
    ],

    /*
     * beforeSend sisi client membuang event demo dan menyaring nilai
     * event-nya sendiri sebatas pola data pelanggan di teks exception,
     * message, dan extra; saringan request lengkap tetap di
     * src/instrumentation.ts untuk event server. Breadcrumb disaring
     * lewat beforeBreadcrumb di atas.
     */
    beforeSend(event) {
      // Demo lokal tidak pernah melapor ke Sentry production. Tanpa ini,
      // satu kesalahan saat menguji development akan tercampur ke dashboard
      // production dan membuat nomor error tidak dipercaya.
      if (process.env.NODE_ENV !== "production") return null;
      // URL halaman dan Referer browser ikut terbawa event client. Di
      // halaman lacak keduanya bisa memuat ?ticket=SRV-... yang merupakan
      // kredensial bearer status servis. Buang query string-nya sebagai
      // pertahanan kedua setelah beforeBreadcrumb.
      if (event.request) {
        if (typeof event.request.url === "string") {
          event.request.url = event.request.url.split("?")[0];
        }
        if (event.request.headers) {
          delete event.request.headers.Referer;
          delete event.request.headers.referer;
        }
      }
      // Pesan exception bisa memuat nilai kiriman pengguna (IMEI, telepon,
      // kode tiket) dari error driver/logika. Samarkan polanya sebelum
      // event keluar; event tetap diteruskan (bukan dibuang).
      const values = event.exception?.values;
      if (Array.isArray(values)) {
        for (const nilai of values) {
          if (nilai && typeof nilai.value === "string") {
            nilai.value = samarkanPolaSensitif(nilai.value);
          }
        }
      }
      // Message event dan extra bisa memuat nilai kiriman pengguna yang
      // sama (IMEI, telepon, kode tiket), misalnya dari pesan error yang
      // dirangkai aplikasi atau konteks tambahan captureException.
      // Samarkan dengan pola dan kedalaman rekursi yang sama seperti
      // breadcrumb; bentuk event lain tidak diubah di sini.
      if (typeof event.message === "string") {
        event.message = samarkanPolaSensitif(event.message);
      }
      if (event.extra && typeof event.extra === "object") {
        event.extra = Object.fromEntries(
          Object.entries(event.extra).map(([kunci, isi]) => [
            kunci,
            samarkanNilaiSensitif(isi, 3),
          ])
        );
      }
      return event;
    },
      });
    });

  // Di luar browser tidak ada fase idle untuk ditunggu, jadi muat langsung.
  // Di browser, tunda sampai halaman pertama selesai tampil.
  if (typeof window === "undefined") {
    void muatSentry();
  } else {
    window.setTimeout(() => void muatSentry(), 1500);
  }
}
