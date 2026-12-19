// Helper bersama Server Action (BUKAN modul action: tanpa "use server"
// agar boleh mengekspor fungsi sinkron). Hanya dipanggil dari server.
import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Profile, UserRole } from "@/types";
import { checkWriteAccess } from "@/lib/deployment";
export { toISO, toNumber } from "./_value-mappers";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });
export const fail = <T>(error: string): ActionResult<T> => ({ ok: false, error });

export { pesanValidasiDariIssues } from "@/lib/validations";

/**
 * Tandai aktor untuk trigger audit (NFR-07).
 *
 * src/db/client.ts memakai koneksi postgres langsung, jadi auth.uid() selalu
 * NULL di jalur itu dan trigger tidak bisa tahu siapa yang mengubah. Aktor
 * dikirim lewat set_config transaction-local: nilainya berlaku hanya sampai
 * transaction selesai, jadi tidak bocor ke connection milik request lain.
 *
 * Wajib dipanggil DI DALAM db.transaction, sebelum UPDATE. Dipanggil di luar
 * transaction, set_config akan langsung kedaluwarsa dan audit mencatat NULL.
 */
export async function setAuditActor(tx: Db, actorId: string | null): Promise<void> {
  await tx.execute(sql`select set_config('atcell.actor_id', ${actorId ?? ""}, true)`);
}

/** Error standar saat kredensial Supabase belum diisi (UI tetap jalan mode demo). */
export function backendOffline<T>(): ActionResult<T> {
  return fail(
    "Backend Supabase belum dikonfigurasi. Terapkan migrasi supabase/migrations lalu isi .env.local."
  );
}

/** Profil + peran user yang sedang login (null bila belum login / belum konfigurasi). */
export async function getCurrentProfile(): Promise<Profile | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (!data) return null;
  return {
    id: data.id,
    full_name: data.full_name,
    role: data.role,
    phone_number: data.phone_number,
    email: user.email ?? undefined,
    // Kolom username ada sejak migrasi 0005. Tanpa ini, kartu staf untuk
    // pelanggan yang sedang login sendiri berbunyi "@tanpa username".
    username: data.username,
    created_at: data.created_at,
  };
}

/**
 * Gerbang tulis untuk Server Action.
 *
 * Satu-satunya yang ditolak adalah deployment pratinjau, karena pratinjau
 * memakai environment yang sama dengan production, termasuk service role key.
 * Panggil ini SEBELUM requireRole dan sebelum query apa pun, supaya penolakan
 * terjadi tanpa menyentuh database sama sekali.
 *
 * Guardianya: tests/write-gate.test.ts memindai source dan mewajibkan setiap
 * aksi mutasi memanggil fungsi ini.
 */
export function requireWriteAccess(): { ok: true } | { error: string } {
  const access = checkWriteAccess();
  return access.allowed ? { ok: true } : { error: access.reason };
}

/* Label peran berbahasa Indonesia untuk pesan error. Nilai enum dari
   database ("technician") tidak boleh bocor ke layar staf, sama seperti
   peta ROLE_LABEL di portal-sidebar dan halaman staf. */
const LABEL_PERAN: Record<UserRole, string> = {
  admin: "Admin",
  sales: "Sales",
  technician: "Teknisi",
  customer: "Pelanggan",
};

/** Guard peran untuk Server Action. Kembalikan { profile } atau { error }. */
export async function requireRole(
  roles: UserRole[]
): Promise<{ profile: Profile } | { error: string }> {
  if (!isSupabaseConfigured()) {
    return {
      error:
        "Backend Supabase belum dikonfigurasi. Terapkan migrasi supabase/migrations lalu isi .env.local.",
    };
  }
  const profile = await getCurrentProfile();
  if (!profile) return { error: "Belum login. Masuk dulu lewat portal." };
  if (!roles.includes(profile.role)) {
    return {
      error: `Peran ${LABEL_PERAN[profile.role]} tidak berhak melakukan aksi ini.`,
    };
  }
  return { profile };
}


/**
 * Kode error SQLSTATE dari error apa pun.
 *
 * Drizzle membungkus error driver dalam DrizzleQueryError tanpa menyalin
 * `code`, jadi pemeriksaan `error.code` langsung tidak pernah cocok. Error
 * Supabase/PostgREST tetap membawa `code` di objeknya sendiri. Keduanya
 * dibaca di sini supaya pemanggil tidak perlu tahu asalnya.
 */
export function pgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const e = error as { code?: unknown; cause?: unknown };
  if (typeof e.code === "string") return e.code;
  const cause = e.cause as { code?: unknown } | undefined;
  return typeof cause?.code === "string" ? cause.code : undefined;
}
