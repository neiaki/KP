"use client";

import { useEffect } from "react";
import Script from "next/script";

/**
 * Menerapkan kelas .dark di <html> dari localStorage saja.
 *
 * Default selalu mode terang, bukan mengikuti preferensi OS. Aturan proyek
 * sudah menetapkan mode gelap sebagai pilihan eksplisit lewat kelas .dark di
 * <html>, jadi system dark mode tidak ikut menentukan tampilan awal.
 *
 * Dijalankan sebagai effect (bukan <script> inline) agar React 19 tidak
 * melempar console error "script tag while rendering component".
 * <html> dan <body> memakai suppressHydrationWarning sehingga selisih
 * kelas awal tidak memicu hydration mismatch.
 */
export function ThemeInit() {
  useEffect(() => {
    try {
      const stored = localStorage.getItem("atcell-theme");
      document.documentElement.classList.toggle("dark", stored === "dark");
    } catch {
      /* abaikan, tetap mode terang */
    }
  }, []);

  // Kelas .dark diterapkan sebelum paint agar tidak ada flash terang.
  // Script next/script dipakai (bukan <script> mentah) sesuai aturan proyek.
  // Effect di atas tetap jadi jaring pengaman untuk remount sisi klien.
  return (
    // beforeInteractive di app router memang wajib berada di root layout;
    // RootProviders/RootShell adalah satu-satunya jalur kedua layout.
    // eslint-disable-next-line @next/next/no-before-interactive-script-outside-document -- root-shell dipakai kedua root layout
    <Script id="atcell-theme-init" strategy="beforeInteractive">
      {`(function(){try{if(localStorage.getItem("atcell-theme")==="dark"){document.documentElement.classList.add("dark")}}catch(e){}})();`}
    </Script>
  );
}
