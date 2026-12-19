import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/*
 * Instance formatter Intl dibuat sekali dan dipakai ulang. Konstruktor
 * Intl.NumberFormat dan Intl.DateTimeFormat adalah bagian mahal dari
 * ketiga fungsi format di bawah, yang dipakai di hampir setiap harga
 * dan tanggal di situs, sedangkan instance formatter bersifat stateless
 * untuk .format() sehingga aman dibagi antar pemanggilan.
 */
const idrFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(locale: string, style: "medium" | "long"): Intl.DateTimeFormat {
  // Kunci cache dinormalisasi ke dua cabang nyata (id/en), bukan string
  // locale bebas dari pemanggil, supaya Map tidak tumbuh tanpa batas
  // bila ada pemanggil dengan nilai locale di luar dua itu.
  const normalized = locale === "en" ? "en" : "id";
  const key = `${normalized}-${style}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(normalized === "en" ? "en-US" : "id-ID", {
      dateStyle: style,
      ...(style === "medium" ? { timeStyle: "short" as const } : {}),
    });
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

export function formatIDR(amount: number): string {
  return idrFormatter.format(amount);
}

export function formatDate(dateStr: string | Date, locale: string = "id"): string {
  const d = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
  // Intl melempar RangeError untuk Date invalid; satu tanggal rusak dari data
  // tidak boleh menjatuhkan seluruh render.
  if (Number.isNaN(d.getTime())) return "-";
  return dateFormatter(locale, "medium").format(d);
}

/**
 * Tanggal tanpa jam, untuk hal yang berlaku seharian penuh dan jamnya cuma
 * menambah derau (mis. akhir masa garansi servis).
 */
export function formatDateOnly(dateStr: string | Date, locale: string = "id"): string {
  const d = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
  if (Number.isNaN(d.getTime())) return "-";
  return dateFormatter(locale, "long").format(d);
}
