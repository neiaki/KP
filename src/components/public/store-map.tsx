"use client";

import React, { useState } from "react";
import { MapPin } from "lucide-react";

/* Satu-satunya sumber peta toko: URL embed resmi dari Google Maps
   (Share > Embed) sehingga pin jatuh persis di tempat usaha,
   bukan hasil kueri teks yang bisa meleset. */
const EMBED_SRC =
  "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3966.205050029677!2d106.67981999999999!3d-6.2366814999999995!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x2e69fa339a58131f%3A0xfc71c2a2509f322e!2sat%20cell!5e0!3m2!1sen!2sid";

export function StoreMap({
  title,
  href,
  address,
  linkLabel,
}: {
  title: string;
  /* Diisi pemanggil yang punya URL peta toko (About): selama iframe
     lazy belum termuat atau gagal, kotaknya diisi satu tautan utuh
     berisi pin, alamat, dan label dari URL yang sama, bukan persegi
     abu kosong. Pemanggil lama tanpa href tetap menerima iframe polos
     persis seperti sebelumnya. */
  href?: string;
  address?: string;
  linkLabel?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const showFallback = Boolean(href) && !loaded;

  return (
    <div className="relative h-72 w-full bg-paper lg:h-full lg:min-h-80">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={linkLabel ?? title}
          aria-hidden={loaded || undefined}
          tabIndex={loaded ? -1 : undefined}
          className={`absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center transition-opacity duration-200 ${
            loaded ? "pointer-events-none opacity-0" : "opacity-100"
          }`}
        >
          <MapPin className="h-8 w-8 text-accent" aria-hidden="true" />
          {address ? (
            <span className="max-w-sm text-sm font-bold leading-relaxed text-ink">
              {address}
            </span>
          ) : null}
          {linkLabel ? (
            <span className="text-sm font-bold text-accent-deep underline decoration-accent underline-offset-4">
              {linkLabel}
            </span>
          ) : null}
        </a>
      ) : null}
      <iframe
        title={title}
        width="100%"
        height="100%"
        className={`absolute inset-0 h-full w-full border-0 ${
          showFallback ? "opacity-0" : "opacity-100"
        }`}
        loading="lazy"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        src={EMBED_SRC}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(false)}
      />
    </div>
  );
}
