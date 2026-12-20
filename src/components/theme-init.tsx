"use client";

import { useEffect } from "react";

/** Menulis preferensi tema ke cookie yang dibaca server saat render. */
export function tulisCookieTema(dark: boolean): void {
  try {
    const aman = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `atcell-theme=${dark ? "dark" : "light"}; path=/; max-age=31536000; samesite=lax${aman}`;
  } catch {
    /* abaikan, tema tetap berubah untuk sesi ini */
  }
}

/**
 * Menyeleraskan kelas .dark di <html> setelah hydrate.
 *
 * Default selalu mode terang, bukan mengikuti preferensi OS. Aturan proyek
 * sudah menetapkan mode gelap sebagai pilihan eksplisit lewat kelas .dark di
 * <html>, jadi system dark mode tidak ikut menentukan tampilan awal.
 *
 * Dulu ada inline <Script strategy="beforeInteractive"> agar tema gelap
 * terpasang sebelum paint. Script itu dihapus karena nonce CSP dibuat per
 * request: HTML halaman statis selalu membawa nonce kosong sementara client
 * merender nonce undefined. Itu memicu hydration mismatch dan di production
 * script-nya tetap diblokir.
 *
 * Sekarang preferensi juga ditulis ke cookie atcell-theme setiap toggle,
 * dan kedua root layout membacanya di server (temaGelapDariCookie di
 * root-shell.tsx), jadi HTML pertama sudah membawa kelas dark. Cookie adalah
 * sumber yang menang: localStorage hanya dipakai bila cookie absen, lalu
 * dimigrasi ke cookie supaya kunjungan berikutnya tidak berkedip. Urutan
 * ini penting bila setItem gagal (kuota): nilai light lama di localStorage
 * tidak boleh membalik tema server dari cookie dark.
 */
export function ThemeInit() {
  useEffect(() => {
    try {
      const stored = localStorage.getItem("atcell-theme");
      const dariCookie = document.cookie.match(/(?:^|;\s*)atcell-theme=(dark|light)/)?.[1];
      const tema = dariCookie ?? stored ?? null;
      document.documentElement.classList.toggle("dark", tema === "dark");
      if (!dariCookie && (stored === "dark" || stored === "light")) {
        tulisCookieTema(stored === "dark");
      }
    } catch {
      /* abaikan, tetap mode terang */
    }
  }, []);

  return null;
}
