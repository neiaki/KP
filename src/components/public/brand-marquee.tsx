import React from "react";
import Link from "next/link";
import { BRANDS, type BrandFilter } from "@/lib/shop";
import { BrandLogo } from "@/components/public/brand-mark";
import { Locale } from "@/lib/translations";

/*
 * Strip merek statis. Nama berkas dan ekspor dipertahankan dari versi
 * marquee berjalan sebelumnya supaya tidak ada perubahan path impor.
 *
 * Dulu strip ini marquee endless yang menggandakan logo empat kali dan
 * mengkliknya hanya mengubah filter etalase di halaman yang sama tanpa
 * umpan balik yang jelas. Sekarang strip ini daftar tautan biasa: setiap
 * merek membawa pengunjung ke katalog dengan filter merek itu dari URL,
 * yang memang sumber kebenaran filter katalog. Tidak ada animasi berjalan,
 * tidak ada tombol jeda, dan tidak ada JavaScript sama sekali.
 */
export function BrandMarquee({ locale }: { locale: Locale }) {
  const logos = BRANDS.filter(
    (b): b is Exclude<BrandFilter, "all"> => b !== "all"
  );

  return (
    <section
      aria-label={locale === "en" ? "Brands available" : "Merek yang tersedia"}
      className="mt-10 border-y border-line bg-card py-6 sm:mt-14"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-2 px-4 sm:px-6 lg:px-8">
        {logos.map((b) => (
          <Link
            key={b}
            href={`/${locale}/catalog?brand=${encodeURIComponent(b)}`}
            className="flex items-center gap-2 rounded-full border border-line bg-paper px-4 py-2.5 text-ink transition-[background-color,border-color,color,transform] duration-200 ease-out hover:border-accent hover:bg-accent-soft hover:text-accent-deep motion-safe:active:scale-[0.98]"
            aria-label={
              locale === "en" ? `See ${b} phones` : `Lihat HP ${b}`
            }
          >
            <BrandLogo brand={b} active={false} colored size="h-6 w-6" />
            {/* Tanpa text-ink di sini: warna label mewarisi dari tautan
                supaya hover:text-accent-deep di tautan benar-benar
                berlaku. Sebelumnya span selalu menang sendiri. */}
            <span className="text-sm font-bold">{b}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
