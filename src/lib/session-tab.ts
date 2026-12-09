/*
 * Penanda sesi antar-tab untuk mode live.
 *
 * Cookie sesi Supabase adalah satu nilai untuk seluruh browser pada satu
 * domain, jadi login di tab lain menimpa sesi tab yang sedang terbuka.
 * Tanpa penanda ini tab lama tidak tahu apa-apa: store-nya tetap menampilkan
 * role lama sampai refresh, lalu role-nya berubah mengikuti login terakhir
 * di tab mana pun. Tab yang baru memuat snapshot portal menulis identitas
 * sesi yang barusan dibacanya dari server ke localStorage; tab lain yang
 * menerima event storage membandingkan identitas itu dengan miliknya.
 *
 * Modul ini sengaja murni (tanpa React dan tanpa DOM) supaya keputusan
 * "tab ini sudah digantikan" bisa dites tanpa browser.
 */

export const SESSION_HEARTBEAT_KEY = "atcell-session-heartbeat";

/*
 * Satu modul di satu dokumen tab. Setiap tab punya dokumen dan konteks
 * JavaScript sendiri, jadi cache modul ini stabil per tab tanpa perlu
 * disimpan di storage bersama yang justru dibaca semua tab. Nilai ini
 * hanya dipakai di runtime klien setelah mount (effect dan penulisan
 * heartbeat), tidak pernah dirender, jadi tidak ada mismatch hidrasi.
 */
let tabIdCache: string | null = null;

export function sessionTabId(): string {
  if (!tabIdCache) {
    tabIdCache =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  return tabIdCache;
}

export type SessionHeartbeat = {
  tabId: string;
  profileId: string;
  role: string;
  savedAt: number;
};

export function parseSessionHeartbeat(
  raw: string | null,
): SessionHeartbeat | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const kandidat = parsed as Record<string, unknown>;
    if (
      typeof kandidat.tabId !== "string" ||
      typeof kandidat.profileId !== "string" ||
      typeof kandidat.role !== "string" ||
      typeof kandidat.savedAt !== "number" ||
      !kandidat.tabId ||
      !kandidat.profileId ||
      !kandidat.role
    ) {
      return null;
    }
    return {
      tabId: kandidat.tabId,
      profileId: kandidat.profileId,
      role: kandidat.role,
      savedAt: kandidat.savedAt,
    };
  } catch {
    return null;
  }
}

/*
 * Tulis heartbeat sesi terbaru. Sengaja tinggal di sini, bukan di store.ts:
 * store.ts dijaga test agar tidak menyentuh storage browser sama sekali
 * (pemisahan jalur demo/live), sedangkan penanda sesi ini urusan live.
 * Kegagalan tulis (storage penuh, mode privat) ditelan karena tab tetap
 * benar tanpa penanda; yang hilang hanya peringatan antar-tab.
 */
export function writeSessionHeartbeat(heartbeat: SessionHeartbeat): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SESSION_HEARTBEAT_KEY, JSON.stringify(heartbeat));
  } catch {
    // Diam saja: lihat alasan di atas.
  }
}

/*
 * True hanya bila heartbeat datang dari tab lain dan identitas profilnya
 * berbeda dari yang sudah diterapkan tab ini. Heartbeat tab sendiri selalu
 * cocok dengan dirinya, dan heartbeat profil yang sama dari tab lain bukan
 * pergantian sesi, melainkan tab lain yang membaca cookie yang sama.
 */
export function isSessionSupersededBy(
  appliedProfileId: string | null,
  tabId: string,
  heartbeat: SessionHeartbeat | null,
): boolean {
  if (!appliedProfileId || !heartbeat) return false;
  return (
    heartbeat.tabId !== tabId && heartbeat.profileId !== appliedProfileId
  );
}
