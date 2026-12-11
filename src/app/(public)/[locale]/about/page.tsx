import React from "react";
import type { Metadata } from "next";
import { buildRouteMetadata } from "@/app/sitemap";
import { AboutContent } from "./about-content";
import { Locale } from "@/lib/translations";
import { getPublicImageUrls } from "@/lib/actions/public";
import { dbBatch } from "@/db/client";
import { getServerPublicSnapshot } from "@/lib/public-settings-server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildRouteMetadata("about", locale);
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const resolvedParams = await params;
  const locale: Locale = resolvedParams.locale === "en" ? "en" : "id";

  // dbBatch satu elemen, sama seperti di page.tsx: about dirender bersamaan
  // dengan layout, dan dua query paralel di pool satu koneksi akan menggantung
  // tanpa galat (504 FUNCTION_INVOCATION_TIMEOUT di Vercel).
  const [imageUrls] = await dbBatch([
    () => getPublicImageUrls().catch((): Record<string, string> => ({})),
  ]);

  // Berurutan setelah peta gambar, dengan alasan pool yang sama seperti di
  // atas. Snapshot publik di-cache 60 detik di proses server, jadi panggilan
  // ini biasanya menjawab dari memori dan layout yang dirender bersamaan
  // memakai pembacaan yang sama.
  const snapshot = await getServerPublicSnapshot();

  return (
    <AboutContent
      locale={locale}
      imageUrls={imageUrls}
      storeSettings={snapshot.storeSettings}
      products={snapshot.products}
      inventoryUnits={snapshot.inventoryUnits}
    />
  );
}
