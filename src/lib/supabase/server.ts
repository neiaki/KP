import { cookies } from "next/headers";
import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { getSupabaseAnonKey, getSupabaseCookieDomain, getSupabaseUrl } from "./config";
import { authCookieOptions } from "./cookie-options";

/**
 * Client untuk Server Component / Server Action / Route Handler.
 * Memakai cookie user (RLS per peran PRD Bab 7 tetap ditegakkan database).
 */
export async function createClient() {
  const cookieStore = await cookies();
  const cookieDomain = getSupabaseCookieDomain();
  return createServerClient<Database>(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll() {
        return parseCookieHeader(cookieStore.toString());
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(
              name,
              value,
              cookieDomain ? { ...options, domain: cookieDomain } : options
            )
          );
        } catch (error) {
          // Server Component hanya bisa membaca cookie, dan itu satu-satunya
          // kegagalan yang boleh diabaikan: refresh sesi sudah ditangani
          // proxy.ts. Kegagalan lain (mis. penulisan cookie di Server Action)
          // berarti sesi baru tidak tersimpan padahal aksi terlihat sukses,
          // jadi lempar ulang agar tidak ditelan diam-diam. Nilai cookie tidak
          // pernah dicetak atau disisipkan ke pesan.
          if (
            error instanceof Error &&
            error.message.includes("Server Action or Route Handler")
          ) {
            return;
          }
          throw error;
        }
      },
    },
  });
}
