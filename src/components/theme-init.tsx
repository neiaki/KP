"use client";

import { useEffect } from "react";

/**
 * Menerapkan kelas .dark di <html> dari localStorage saja.
 *
 * Default selalu mode terang, bukan mengikuti preferensi OS. Aturan proyek
 * sudah menetapkan mode gelap sebagai pilihan eksplisit lewat kelas .dark di
 * <html>, jadi system dark mode tidak ikut menentukan tampilan awal.
 *
 * Dulu ada inline <Script strategy="beforeInteractive"> agar tema gelap
 * terpasang sebelum paint. Script itu dihapus karena nonce CSP dibuat per
 * request: HTML halaman statis selalu membawa nonce kosong sementara client
 * merender nonce undefined. Itu memicu hydration mismatch dan di production
 * script-nya tetap diblokir. Effect di bawah tetap jadi sumber kebenaran;
 * konsekuensinya pengguna mode gelap melihat kilasan terang setelah hydrate.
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

  return null;
}
