"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Locale } from "@/lib/translations";

/*
 * Pemuatan tertunda untuk section ulasan beranda.
 *
 * Ulasan berada jauh di bawah fold dan datanya sendiri dimuat client lewat
 * /api/reviews setelah mount, jadi chunk section ini tidak perlu bersaing
 * dengan konten pertama pengunjung. Wrapper memasangnya saat section
 * mendekati viewport (margin 600px) atau setelah enam detik, mana yang
 * lebih dulu. Memasang sebelum terlihat menjaga skeleton ulasan tidak
 * menggeser apa pun yang sedang dilihat. Sampai aktif, wrapper merender
 * ruang kosong setinggi skeleton internal section per breakpoint
 * (kurang lebih 760px di mobile satu kolom, 400px di sm dua kolom, 220px
 * di lg empat kolom, termasuk padding atasnya), supaya footer tidak ikut
 * bergeser ketika section masuk.
 */
const ReviewsSection = dynamic(
  () =>
    import("@/components/public/reviews-section").then((m) => m.ReviewsSection),
  {
    ssr: false,
    loading: () => (
      <div className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8" aria-hidden="true">
        <div className="min-h-[704px] sm:min-h-[344px] lg:min-h-[164px]" />
      </div>
    ),
  }
);

export function ReviewsSectionLazy({
  locale,
  mapsUrl,
}: {
  locale: Locale;
  mapsUrl: string;
}) {
  const [aktif, setAktif] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const fallback = window.setTimeout(() => setAktif(true), 6000);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setAktif(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px" }
    );
    observer.observe(node);
    return () => {
      window.clearTimeout(fallback);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={ref}>
      {aktif ? (
        <ReviewsSection locale={locale} mapsUrl={mapsUrl} />
      ) : (
        <div className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8" aria-hidden="true">
          <div className="min-h-[704px] sm:min-h-[344px] lg:min-h-[164px]" />
        </div>
      )}
    </div>
  );
}
