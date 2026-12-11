"use client";

import { useState } from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import { useStore } from "@/context/store-context";

export function BackendStatus() {
  const { backendError, isLiveBackend, refresh } = useStore();
  const [retrying, setRetrying] = useState(false);
  // Pesan yang sudah ditutup pengunjung. Banner untuk pesan yang sama tidak
  // muncul lagi, tetapi pesan galat baru tetap ditampilkan.
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  if (!isLiveBackend || !backendError) return null;
  if (dismissedFor === backendError) return null;

  const retry = async () => {
    // Percobaan ulang yang gagal dengan pesan yang sama harus menampilkan
    // banner lagi, jadi penutupan sebelumnya dibuka sebelum memuat ulang.
    setDismissedFor(null);
    setRetrying(true);
    try {
      await refresh();
    } finally {
      setRetrying(false);
    }
  };

  /*
   * Banner ini overlay fixed, bukan bagian aliran halaman (keputusan U1).
   * Versi in-flow menambah baris baru di atas konten saat snapshot gagal,
   * sehingga seluruh halaman terdorong ke bawah dan CLS melonjak pada saat
   * pengguna justru sedang menunggu. Overlay fixed tidak menggeser tata
   * letak sama sekali. Harga yang dibayar: banner menutupi sebagian konten
   * paling atas selama tampil, dan tombol tutup memberi jalan keluar tanpa
   * menyembunyikan fakta bahwa data mungkin basi.
   */
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[70] border-b border-warn/30 bg-warn-bg px-4 py-2 text-xs text-warn shadow-md"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{backendError}</span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            onClick={() => void retry()}
            disabled={retrying}
            className="inline-flex shrink-0 items-center gap-1 font-semibold underline underline-offset-2 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} />
            <span>{retrying ? "Memuat..." : "Coba lagi"}</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissedFor(backendError)}
            aria-label="Tutup pesan galat"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
    </div>
  );
}
