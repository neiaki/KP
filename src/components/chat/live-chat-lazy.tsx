"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";

/*
 * Pemuatan tertunda untuk widget chat pelanggan.
 *
 * Widget itu 408 baris komponen client yang terpasang di semua halaman
 * publik, jadi chunk-nya ikut unduhan pertama pengunjung etalase yang
 * bahkan belum tentu membuka chat. Dynamic import memisahkannya ke chunk
 * async, dan penundaan empat detik memberi halaman waktu tampil lebih dulu.
 * Tombol chat yang fixed posisinya tidak menggeser tata letak saat akhirnya
 * muncul, jadi CLS tidak terpengaruh. Pengunjung yang butuh bantuan hampir
 * selalu sudah membaca halaman lebih dari empat detik sebelum menekan chat.
 */
const LiveChatWidget = dynamic(
  () =>
    import("@/components/chat/live-chat-widget").then((m) => m.LiveChatWidget),
  { ssr: false, loading: () => null }
);

export function LiveChatLazy() {
  const [aktif, setAktif] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setAktif(true), 4000);
    return () => window.clearTimeout(timer);
  }, []);

  if (!aktif) return null;
  return <LiveChatWidget />;
}
