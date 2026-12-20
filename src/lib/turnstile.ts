/*
 * Verifikasi token Turnstile (pemeriksa manusia Cloudflare) di server.
 *
 * Kontraknya sengaja ketat soal kegagalan:
 *
 * - Tanpa TURNSTILE_SECRET_KEY di environment, verifikasi dilewati
 *   (`skipped: true`). Itu keadaan demo lokal dan pilot sebelum kunci
 *   Cloudflare dipasang, bukan keadaan production yang aman.
 * - Bila secret terisi, token wajib ada dan lolos Siteverify. Token
 *   hilang, kedaluwarsa, sudah terpakai, atau Siteverify tidak
 *   terjangkau semuanya gagal dengan pesan generik yang sama. Pesan
 *   error provider tidak pernah diteruskan ke pemanggil anonim.
 * - Secret dibaca dari environment tiap panggilan dan tidak pernah
 *   masuk log, respons, atau pesan error.
 */

export type TurnstileResult =
  | { ok: true; skipped: boolean }
  | { ok: false; error: string };

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5000;

const PESAN_GAGAL = "Verifikasi manusia gagal. Coba lagi sebentar.";

export async function verifyTurnstileToken(
  token: string | null | undefined,
  remoteIp?: string,
  fetcher: typeof fetch = fetch
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    return { ok: true, skipped: true };
  }
  if (typeof token !== "string" || token.trim() === "") {
    return { ok: false, error: PESAN_GAGAL };
  }

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);

  let data: unknown;
  try {
    const response = await fetcher(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      return { ok: false, error: PESAN_GAGAL };
    }
    data = await response.json();
  } catch {
    return { ok: false, error: PESAN_GAGAL };
  }

  const sukses =
    typeof data === "object" &&
    data !== null &&
    (data as { success?: unknown }).success === true;
  return sukses ? { ok: true, skipped: false } : { ok: false, error: PESAN_GAGAL };
}
