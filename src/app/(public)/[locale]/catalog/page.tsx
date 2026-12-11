import React, { Suspense } from "react";
import type { Metadata } from "next";
import { buildRouteMetadata } from "@/app/sitemap";
import { CatalogContent } from "./catalog-content";
import { Locale } from "@/lib/translations";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return buildRouteMetadata("catalog", locale);
}

export default async function CatalogPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const resolvedParams = await params;
  const locale: Locale = resolvedParams.locale === "en" ? "en" : "id";

  return (
    <Suspense
      fallback={
        // Ruang cadangan setinggi konten pertama katalog. useSearchParams()
        // di CatalogContent memaksa Next mengirim shell lebih dulu; tanpa
        // cadangan ini footer langsung di bawah header pada HTML pertama,
        // lalu terdorong sejauh tinggi grid saat konten menyusul. Itu
        // sumber CLS katalog 0,654 di Lighthouse (U2). Dengan tinggi
        // cadangan ini footer mulai di luar viewport, jadi kedatangan
        // konten tidak menggeser apa pun yang terlihat. Berbeda dengan
        // trade-in, katalog tidak bisa melepas useSearchParams() karena
        // seluruh filter adalah URL yang ditulis balik dari client.
        <div
          className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
          aria-hidden="true"
        >
          <div className="min-h-[1150px]">
            <div className="h-9 w-64 rounded-lg bg-line/60" />
            <div className="mt-6 h-11 w-full rounded-lg bg-line/60" />
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="h-72 rounded-xl bg-line/60" />
              <div className="h-72 rounded-xl bg-line/60" />
              <div className="h-72 rounded-xl bg-line/60" />
            </div>
          </div>
        </div>
      }
    >
      <CatalogContent locale={locale} />
    </Suspense>
  );
}
