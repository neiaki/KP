import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { pickClientIp } from "@/lib/client-ip";
import { consumeRateLimit } from "@/lib/rate-limit";
import { getGoogleReviews } from "@/lib/reviews";

export const revalidate = 86400;

/**
 * Batas baca ulasan per IP, pola yang sama dengan action publik di
 * src/lib/actions/public.ts (kunci dari pickClientIp, jendela 1 menit).
 * Sengaja longgar: satu render beranda memuat section ini sekali, jadi
 * batas ini hanya menahan penyapuan, bukan pengunjung sah. Key terpisah
 * dari bucket publik supaya kuota keduanya tidak saling memakan.
 */
const REVIEWS_PER_IP_LIMIT = 300;
const REVIEWS_PER_IP_WINDOW_MS = 60_000;

export async function GET() {
  // Kuota dipotong sebelum getGoogleReviews() supaya permintaan yang
  // sudah lewat batas tidak ikut menyentuh cache/Places sama sekali.
  // Kegagalan limiter sendiri (misalnya headers di luar konteks request)
  // tidak boleh mengubah respons: jalur itu lanjut seperti semula, hanya
  // penolakan kuota yang boleh menjawab 429.
  try {
    const clientId = pickClientIp(await headers());
    const verdict = consumeRateLimit(
      `reviews-ip:${clientId}`,
      REVIEWS_PER_IP_LIMIT,
      REVIEWS_PER_IP_WINDOW_MS
    );
    if (!verdict.allowed) {
      return NextResponse.json(
        { ok: false, data: null },
        {
          status: 429,
          headers: { "Retry-After": String(verdict.retryAfterSeconds) },
        }
      );
    }
  } catch {
    // Limiter tidak tersedia: teruskan ke jalur normal di bawah.
  }

  const data = await getGoogleReviews();
  return NextResponse.json({ ok: data !== null, data });
}
