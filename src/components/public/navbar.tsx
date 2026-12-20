"use client";

import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { translations, Locale } from "@/lib/translations";
import { Search, Menu, X, LogIn } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

export function PublicNavbar({ locale }: { locale: Locale }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [keyword, setKeyword] = useState("");
  const pathname = usePathname();
  const router = useRouter();
  const t = translations[locale];
  const isLoginPath = pathname === `/${locale}/login`;

  const getSwitchLocaleHref = (targetLocale: Locale) => {
    const segments = pathname.split("/");
    if (segments[1] === "id" || segments[1] === "en") {
      segments[1] = targetLocale;
      return segments.join("/") || `/${targetLocale}`;
    }
    return `/${targetLocale}`;
  };

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = keyword.trim();
    router.push(
      q ? `/${locale}/catalog?q=${encodeURIComponent(q)}` : `/${locale}/catalog`
    );
    setMobileMenuOpen(false);
  };

  const links = [
    { href: `/${locale}/catalog`, label: t.nav.catalog },
    { href: `/${locale}/trade-in`, label: t.nav.tradeIn },
    { href: `/${locale}/tracking`, label: t.nav.tracking },
  ];

  return (
    <>
      <p
        data-hide-on-login
        className="bg-accent px-4 py-2 text-center text-xs font-semibold leading-4 text-white"
      >
        {locale === "en"
          ? "Free tempered glass and case for every new phone, 0% installment up to 12 months"
          : "Gratis tempered glass dan silikon untuk setiap HP baru, cicilan 0% sampai 12 bulan"}
      </p>
      <header className="sticky top-0 z-40 border-b border-line bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-4 sm:px-6 lg:px-8">
          {/* Marka merek tetap jadi tautan ke beranda. Keputusan ini
              menyimpang dari 10 varian mockup yang merendernya sebagai label
              biasa, dan alasannya ada di docs/README.md. Yang dijaga di sini
              cuma satu: setiap tautan di bilah header menutup menu mobile
              dulu. Menu itu ditumpuk di bawah bilah yang sama, jadi menaut
              ke beranda atau ganti bahasa dari tablet (sm sampai lg, di sana
              tombol ID/EN dan tombol menu masih berdampingan) akan memindah
              halaman sambil membiarkan menu tetap terbuka. Tautan di dalam
              panel menu sudah menutupnya; yang di luar panel ini belum. */}
          <Link
            href={`/${locale}`}
            onClick={() => setMobileMenuOpen(false)}
            className="inline-flex min-h-11 shrink-0 items-center gap-2"
          >
            <Image
              src="/brand/logo-icon.svg"
              alt=""
              width={36}
              height={36}
              className="h-9 w-9"
              unoptimized
            />
            <span className="leading-tight">
              <span className="block text-[17px] font-extrabold tracking-tight text-ink">
                At Cell
              </span>
              <span className="block text-[11px] font-medium text-muted">
                {locale === "en" ? "Phones and service, Serpong" : "HP dan servis, Serpong"}
              </span>
            </span>
          </Link>

          <form onSubmit={submitSearch} className="hidden min-w-0 flex-1 md:block" role="search">
            <label htmlFor="nav-search" className="sr-only">
              {locale === "en" ? "Search phones" : "Cari HP"}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <input
                id="nav-search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t.hero.searchPlaceholder}
                className="h-11 w-full rounded-lg border border-line bg-paper pl-10 pr-20 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="submit"
                className="absolute right-0 top-0 min-h-10 rounded-r-lg bg-accent px-4 text-xs font-bold text-white transition-[background-color,transform] duration-200 ease-out hover:bg-accent-deep motion-safe:active:scale-[0.98] sm:right-1 sm:top-1 sm:min-h-10 sm:rounded-lg"
              >
                {locale === "en" ? "Search" : "Cari"}
              </button>
            </div>
          </form>

          <nav className="ml-auto hidden shrink-0 items-center gap-1 lg:flex" aria-label={locale === "en" ? "Main" : "Utama"}>
            {links.map((link) => {
              const aktif = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={aktif ? "page" : undefined}
                  className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-bold transition-colors duration-200 hover:bg-paper active:bg-accent-soft ${aktif ? "bg-paper text-accent-deep" : "text-ink"}`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
            {/* Segmented control: segmen px-3 py-2 rounded-lg supaya target
                sentuh desktop ikut membesar. Versi mobile di bawah sudah
                min-h-11. */}
            <div
              role="group"
              className="hidden items-center rounded-lg border border-line p-0.5 text-xs font-bold sm:flex"
              aria-label={locale === "en" ? "Language" : "Bahasa"}
            >
              <Link
                href={getSwitchLocaleHref("id")}
                onClick={() => setMobileMenuOpen(false)}
                className={`inline-flex min-h-10 items-center rounded-lg px-3 py-2 transition-colors duration-200 ${locale === "id" ? "bg-accent text-white" : "text-muted hover:text-accent-deep"}`}
              >
                ID
              </Link>
              <Link
                href={getSwitchLocaleHref("en")}
                onClick={() => setMobileMenuOpen(false)}
                className={`inline-flex min-h-10 items-center rounded-lg px-3 py-2 transition-colors duration-200 ${locale === "en" ? "bg-accent text-white" : "text-muted hover:text-accent-deep"}`}
              >
                EN
              </Link>
            </div>
            <ThemeToggle />
            {/* Aksi WhatsApp pindah ke footer dan live chat, jadi slot
                navbar ini dipakai pintu masuk portal staf. */}
            {!isLoginPath ? (
              <Link
                href={`/${locale}/login`}
                onClick={() => setMobileMenuOpen(false)}
                aria-label={
                  locale === "en" ? "Sign in to staff portal" : "Masuk ke portal staf"
                }
                className="hidden min-h-10 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-bold text-white transition-[background-color,transform] duration-200 ease-out hover:bg-accent-deep motion-safe:active:scale-[0.98] sm:inline-flex"
              >
                <LogIn className="h-4 w-4" />
                {t.nav.signIn}
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink transition-[background-color,transform] duration-200 ease-out hover:bg-paper active:bg-accent-soft motion-safe:active:scale-[0.98] lg:hidden"
              aria-label={
                mobileMenuOpen
                  ? locale === "en" ? "Close menu" : "Tutup menu"
                  : locale === "en" ? "Open menu" : "Buka menu"
              }
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>

        <div className="px-4 pb-3 md:hidden">
          <form onSubmit={submitSearch} role="search">
            <label htmlFor="nav-search-m" className="sr-only">
              {locale === "en" ? "Search phones" : "Cari HP"}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <input
                id="nav-search-m"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t.hero.searchPlaceholder}
                className="min-h-11 w-full rounded-lg border border-line bg-paper pl-10 pr-20 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="submit"
                className="absolute right-0 top-0 flex min-h-11 items-center rounded-r-lg bg-accent px-3 text-xs font-bold text-white transition-[background-color,transform] duration-200 ease-out hover:bg-accent-deep motion-safe:active:scale-[0.98]"
              >
                {locale === "en" ? "Search" : "Cari"}
              </button>
            </div>
          </form>
        </div>

        {mobileMenuOpen && (
          <div
            id="mobile-navigation"
            className="menu-in border-t border-line bg-card px-4 pb-5 pt-3 lg:hidden"
          >
            <div className="space-y-1">
              {[{ href: `/${locale}`, label: t.nav.home }, ...links].map((link) => {
                const aktif = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={aktif ? "page" : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`block rounded-lg px-3 py-3 text-sm font-bold transition-colors duration-200 hover:bg-paper active:bg-accent-soft ${aktif ? "bg-paper text-accent-deep" : "text-ink"}`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between gap-4 border-t border-line pt-3">
              <span className="text-xs font-bold text-muted">
                {locale === "en" ? "Language" : "Bahasa"}
              </span>
              <div
                role="group"
                className="flex items-center rounded-lg border border-line p-0.5 text-xs font-bold"
                aria-label={locale === "en" ? "Language" : "Bahasa"}
              >
                <Link
                  href={getSwitchLocaleHref("id")}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`inline-flex min-h-11 items-center rounded-md px-3 py-1.5 transition-colors duration-200 ${
                    locale === "id" ? "bg-accent text-white" : "text-muted hover:text-accent-deep"
                  }`}
                >
                  ID
                </Link>
                <Link
                  href={getSwitchLocaleHref("en")}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`inline-flex min-h-11 items-center rounded-md px-3 py-1.5 transition-colors duration-200 ${
                    locale === "en" ? "bg-accent text-white" : "text-muted hover:text-accent-deep"
                  }`}
                >
                  EN
                </Link>
              </div>
            </div>
            {!isLoginPath ? (
              <div className="mt-3">
                <Link
                  href={`/${locale}/login`}
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-accent text-xs font-bold text-white transition-[background-color,transform] duration-200 ease-out hover:bg-accent-deep motion-safe:active:scale-[0.98]"
                >
                  <LogIn className="h-4 w-4" /> {t.nav.signIn}
                </Link>
              </div>
            ) : null}
          </div>
        )}
      </header>
    </>
  );
}
