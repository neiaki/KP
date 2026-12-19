"use client";

import { useEffect, useRef } from "react";

/*
 * Fokus untuk dialog portal.
 *
 * aria-modal="true" tanpa ini hanya janji: Tab masih bisa menjelajah halaman
 * di belakang overlay, fokus tetap di tombol pemicu yang sekarang tertutup
 * overlay, dan halaman di belakang tetap bisa digulir. Hook ini memindahkan
 * fokus ke dialog saat dibuka, menjebak Tab dan Shift+Tab di dalamnya,
 * mengunci gulir body, lalu mengembalikan fokus ke pemicu saat ditutup.
 *
 * Dipakai ModalShell dan dialog inline di halaman pos, service, dan
 * inventory supaya perilakunya sama di seluruh portal. Elemen dialog wajib
 * diberi tabIndex={-1} agar bisa menerima fokus.
 */

const SELECTOR_FOKUS =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Dialog bisa bertumpuk: halaman customers membuka dua ModalShell sekaligus.
// Hanya dialog teratas yang boleh menangani Tab dan mengunci gulir; tanpa
// tumpukan, listener dialog bawah ikut mencuri fokus dari dialog atas.
const tumpukan: HTMLElement[] = [];
let overflowSemula = "";

export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(aktif = true) {
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!aktif) return;
    const dialog = ref.current;
    if (!dialog) return;

    const sebelumnya = document.activeElement as HTMLElement | null;
    if (tumpukan.length === 0) overflowSemula = document.body.style.overflow;
    tumpukan.push(dialog);
    document.body.style.overflow = "hidden";
    dialog.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      if (tumpukan[tumpukan.length - 1] !== dialog) return;

      // Elemen tersembunyi (display:none, input hidden) dilewati: fokus ke
      // sana tidak terlihat dan pengguna hanya merasa Tab berhenti.
      const fokusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(SELECTOR_FOKUS)
      ).filter((el) => el.getClientRects().length > 0);

      if (fokusable.length === 0) {
        // Tidak ada kontrol yang bisa difokus: tahan fokus di dialog.
        event.preventDefault();
        dialog.focus();
        return;
      }

      const pertama = fokusable[0];
      const terakhir = fokusable[fokusable.length - 1];
      const sekarang = document.activeElement;

      // Fokus bisa keluar dialog tanpa Tab (klik area latar yang tidak
      // fokusable membuat activeElement jatuh ke body). Tangkap dan tarik
      // kembali ke dalam sebelum browser memindahkannya ke halaman belakang.
      if (!sekarang || !dialog.contains(sekarang)) {
        event.preventDefault();
        (event.shiftKey ? terakhir : pertama).focus();
        return;
      }

      if (event.shiftKey && (sekarang === pertama || sekarang === dialog)) {
        event.preventDefault();
        terakhir.focus();
      } else if (!event.shiftKey && sekarang === terakhir) {
        event.preventDefault();
        pertama.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const urutan = tumpukan.indexOf(dialog);
      if (urutan !== -1) tumpukan.splice(urutan, 1);
      if (tumpukan.length === 0) document.body.style.overflow = overflowSemula;
      // Kembalikan fokus ke pemicu kalau elemennya masih ada dan fokus tidak
      // sedang dipegang dialog lain yang masih terbuka di atasnya.
      const dipegangDialogLain = tumpukan.some((d) =>
        d.contains(document.activeElement)
      );
      if (sebelumnya?.isConnected && !dipegangDialogLain) sebelumnya.focus();
    };
  }, [aktif]);

  return ref;
}
