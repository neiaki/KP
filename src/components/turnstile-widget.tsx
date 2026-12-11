"use client";

import { useRef } from "react";
import Script from "next/script";

/*
 * Widget Turnstile Cloudflare untuk form masuk. Tanpa site key (demo
 * lokal dan build sebelum environment production terisi) komponen ini
 * tidak merender apa pun dan tidak memuat skrip Cloudflare.
 *
 * Token diteruskan lewat callback onToken. Token Turnstile berlaku
 * sekali pakai, jadi pemanggil wajib me-remount komponen ini (misalnya
 * lewat prop key yang berubah) setelah percobaan masuk yang gagal.
 * Kegagalan memuat atau kedaluwarsa token dilaporkan sebagai null,
 * sehingga pemanggil menggagalkan submit alih-alih mengirim token
 * kosong yang pasti ditolak server.
 */

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    }
  ) => string;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function TurnstileWidget({
  siteKey,
  onToken,
}: {
  siteKey?: string;
  onToken: (token: string | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const renderedRef = useRef(false);

  if (!siteKey) return null;

  const renderWidget = () => {
    const container = containerRef.current;
    if (!container || renderedRef.current || !window.turnstile) return;
    renderedRef.current = true;
    window.turnstile.render(container, {
      sitekey: siteKey,
      callback: (token) => onToken(token),
      "expired-callback": () => onToken(null),
      "error-callback": () => onToken(null),
    });
  };

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        strategy="afterInteractive"
        onReady={renderWidget}
      />
      <div ref={containerRef} className="flex justify-center" />
    </>
  );
}
