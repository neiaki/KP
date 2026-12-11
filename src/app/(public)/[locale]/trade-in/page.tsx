import React from "react";
import type { Metadata } from "next";
import { buildRouteMetadata } from "@/app/sitemap";
import { TradeInContent } from "./trade-in-content";
import { Locale } from "@/lib/translations";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildRouteMetadata("trade-in", locale);
}

export default async function TradeInPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const resolvedParams = await params;
  const locale: Locale = resolvedParams.locale === "en" ? "en" : "id";
  const resolvedSearchParams = await searchParams;
  const unitRaw = resolvedSearchParams.unit;
  const unitParam = Array.isArray(unitRaw) ? (unitRaw[0] ?? null) : (unitRaw ?? null);

  // Nilai ?unit= dibaca di server dan diteruskan sebagai prop. Cara lama
  // membacanya dengan useSearchParams() di komponen client, yang memaksa
  // halaman dibungkus <Suspense>: Next mengirim shell (navbar dan footer)
  // lebih dulu, lalu konten menyusul dan mendorong footer sejauh tinggi
  // konten. Di jaringan lambat itulah CLS 0,8 pada halaman ini (U2). Dengan
  // prop server, konten ikut HTML pertama dan tidak ada pergeseran.
  return <TradeInContent locale={locale} unitParam={unitParam} />;
}
