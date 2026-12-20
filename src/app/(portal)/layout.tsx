import type { Metadata } from "next";
import React from "react";
import "../globals.css";
import { RootProviders, htmlClassDenganTema, temaGelapDariCookie, bodyClass } from "@/components/root-shell";
import { ServiceWorkerRegistrar } from "@/components/pwa/service-worker-registrar";

/*
 * Root layout area portal staf. Root layout kedua ini diperlukan oleh route
 * group: area publik butuh <html lang> yang dinamis, sedangkan portal selalu
 * Bahasa Indonesia. Next.js hanya mengizinkan satu root layout per route
 * group, jadi keduanya harus dipisah di sini.
 *
 * Layout portal (sidebar dan header) tetap di src/app/(portal)/portal/layout.tsx.
 * <main> juga disimpan di sana, supaya tidak ada dua landmark <main> bersarang
 * seperti sebelumnya.
 */

export const metadata: Metadata = {
  title: "At Cell: Toko HP Baru, Second dan Servis di Serpong Utara",
  description:
    "At Cell Serpong Utara: jual HP baru dan second bergaransi dengan IMEI terdaftar, terima tukar tambah, dan servis HP. Tanya stok lewat WhatsApp.",
  /*
   * iOS tidak membaca manifest untuk ikon layar utama, dan tanpa ini app
   * portal yang ter-install akan memakai screenshot halaman sebagai ikon.
   * statusBarStyle translucent membuat bar status menyatu dengan biru
   * aksen, jadi tidak ada garis putih di atas saat app dibuka.
   */
  appleWebApp: {
    capable: true,
    title: "At Cell Portal",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
};

/*
 * Portal wajib dirender per permintaan, bukan diprerender saat build.
 *
 * Content-Security-Policy memakai nonce yang dibuat satu kali per permintaan.
 * Halaman yang diprerender sudah punya skripnya jadi HTML jadi waktu build,
 * sehingga nonce per permintaan tidak akan pernah cocok dan seluruh skrip
 * hydration ditolak browser. Area publik tidak terpengaruh karena halamannya
 * memang sudah dirender per permintaan sejak membaca snapshot langsung.
 *
 * Route segment config harus berada di berkas server, dan layout portal yang
 * berisi sidebar adalah komponen klien, jadi pengaturnya diletakkan di root
 * layout route group ini. Jangan dihapus tanpa membaca src/lib/csp.ts dulu.
 */
export const dynamic = "force-dynamic";

export default async function PortalRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const temaGelap = await temaGelapDariCookie();
  return (
    <html
      lang="id"
      data-scroll-behavior="smooth"
      className={htmlClassDenganTema(temaGelap)}
      suppressHydrationWarning
    >
      <body className={bodyClass} suppressHydrationWarning>
        <RootProviders>
          {children}
          <ServiceWorkerRegistrar />
        </RootProviders>
      </body>
    </html>
  );
}
