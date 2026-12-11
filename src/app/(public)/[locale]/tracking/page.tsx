import React, { Suspense } from "react";
import type { Metadata } from "next";
import { buildTrackingMetadata } from "@/app/sitemap";
import { TrackingContent } from "./tracking-content";
import { Locale } from "@/lib/translations";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}): Promise<Metadata> {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const ticket = Array.isArray(query.ticket) ? query.ticket[0] : query.ticket;
  return buildTrackingMetadata(locale, Boolean(ticket?.trim()));
}

export default async function TrackingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const resolvedParams = await params;
  const locale: Locale = resolvedParams.locale === "en" ? "en" : "id";

  return (
    <Suspense
      fallback={
        // Tinggi cadangan 850px menaruh footer di luar viewport mobile
        // selama shell tampil. Fallback teks setinggi py-20 terlalu pendek:
        // konten yang menyusul mendorong footer yang terlihat sejauh
        // selisihnya dan tercatat sebagai CLS pada pengukuran Lighthouse.
        // Pola yang sama dengan fallback katalog.
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="min-h-[850px]">
            <p role="status" className="text-sm text-muted">
              {locale === "en"
                ? "Loading service tracking data..."
                : "Memuat data pelacakan servis..."}
            </p>
            <div className="mt-6 h-9 w-64 rounded-lg bg-line/60" aria-hidden="true" />
            <div className="mt-6 h-28 w-full max-w-2xl rounded-xl bg-line/60" aria-hidden="true" />
            <div className="mt-4 h-40 w-full rounded-xl bg-line/60" aria-hidden="true" />
          </div>
        </div>
      }
    >
      <TrackingContent locale={locale} />
    </Suspense>
  );
}
