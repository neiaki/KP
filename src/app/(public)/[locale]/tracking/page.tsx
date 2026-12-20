import React from "react";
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
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ locale: localeRaw }, query] = await Promise.all([params, searchParams]);
  const locale: Locale = localeRaw === "en" ? "en" : "id";
  const ticketRaw = query.ticket;
  const ticketParam = Array.isArray(ticketRaw) ? (ticketRaw[0] ?? "") : (ticketRaw ?? "");
  // Nilai ?ticket= dibaca di server dan diteruskan sebagai prop, pola yang
  // sama dengan trade-in. Cara lama membacanya dengan useSearchParams() di
  // komponen client, yang memaksa halaman dibungkus <Suspense>: Next
  // mengirim shell dulu lalu konten menyusul dan mendorong footer. Dengan
  // prop server, konten ikut HTML pertama.
  return <TrackingContent locale={locale} initialTicketParam={ticketParam} />;
}
