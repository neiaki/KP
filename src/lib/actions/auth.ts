"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, asc, desc, eq } from "drizzle-orm";
import { getDb, dbBatch } from "@/db/client";
import { profiles } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getSupabaseServiceRoleKey,
  getSupabaseUrl,
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/config";
import { isSentryDsn } from "@/lib/sentry-dsn";
import {
  customerCreateSchema,
  customerSignUpSchema,
  passwordSchema,
  phoneSchema,
  staffInviteSchema,
  staffRoleSchema,
  usernameSchema,
  wouldLeaveNoAdmin,
} from "@/lib/validations";
import { pickClientIp } from "@/lib/client-ip";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { consumeCredentialAttempt, consumeRateLimit } from "@/lib/rate-limit";
import { deriveUsernameFromEmail } from "@/lib/username";
import { normalizePhoneNumber } from "@/lib/wa";
import type { UserRole } from "@/types";
import {
  backendOffline,
  fail,
  ok,
  pesanValidasiDariIssues,
  requireRole,
  requireWriteAccess,
  setAuditActor,
  type ActionResult,
} from "./_helpers";

/**
 * Laporkan kegagalan jalur auth yang tidak boleh menggagalkan alur terlihat
 * pengguna (respons publik tetap generik). Event dilewatkan ke Sentry dan
 * disaring scrub di beforeSend src/instrumentation.ts sebelum keluar;
 * kegagalan pelaporan sendiri ditelan supaya hasil aksi tidak berubah.
 * Import dinamis mengikuti pola error boundary (bukan import statis):
 * import statis akan menarik SDK Sentry ke bundle aksi auth bahkan saat
 * Sentry tidak aktif, sedangkan di sini tanpa DSN yang sah tidak ada SDK
 * yang dimuat sama sekali.
 */
async function captureScrubbedAuthError(
  error: unknown,
  konteks: string
): Promise<void> {
  if (!isSentryDsn(process.env.SENTRY_DSN)) return;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(
      error instanceof Error ? error : new Error(String(error)),
      { tags: { area: "auth", konteks } }
    );
  } catch {
    /* pelaporan kegagalan tidak boleh mengubah hasil aksi */
  }
}

/**
 * Pembaca IP untuk menjadi kunci throttle kredensial. Logikanya ada di
 * src/lib/client-ip.ts supaya auth dan lacak resi tidak punya dua versi
 * pembacaan IP yang bisa berbeda. Kalau headernya hilang, semua permintaan
 * memakai satu kunci, yang membuat batas lebih ketat dan tidak bisa dipakai
 * untuk melewati limit.
 */
async function getCredentialClientId(): Promise<string> {
  return pickClientIp(await headers());
}

/**
 * Potong kuota percobaan kredensial. Pesannya sengaja TIDAK memakai
 * username, dan pemanggilannya selalu sebelum mencari profil, supaya
 * "terlalu banyak percobaan" tidak berubah jadi cara menebak username mana
 * yang terdaftar. Lihat consumeCredentialAttempt di src/lib/rate-limit.ts.
 */
async function throttleCredential(identifier: string): Promise<string | null> {
  const verdict = consumeCredentialAttempt(await getCredentialClientId(), identifier);
  if (verdict.allowed) return null;
  return `Terlalu banyak percobaan. Coba lagi dalam ${verdict.retryAfterSeconds} detik.`;
}

/**
 * Login portal staf/pelanggan memakai username, bukan email.
 *
 * Pelanggan yang sudah punya nomor terdaftar juga wajib memasukkan nomor HP.
 * Nomor itu dicocokkan sebelum password diverifikasi, tetapi pesan gagal
 * dibuat sama untuk semua sebab supaya username dan nomor tidak bisa
 * dienumerasi lewat percobaan login. Password tetap diverifikasi Supabase
 * sebelum sesi dibuat. Akun pelanggan lama yang nomornya masih kosong tetap
 * bisa masuk dengan username dan kata sandi, lalu diminta melengkapi nomor
 * di halaman akun. Tanpa toleransi ini, akun lama akan terkunci sebelum
 * sempat diisi.
 *
 * Supabase Auth hanya menerima email di signInWithPassword, jadi username
 * dipetakan ke email lewat service_role (bypass RLS, karena policies hanya
 * mengizinkan user membaca baris profil sendiri). Throttle dipotong lebih
 * dulu lagi, di sebelum pencarian profil, supaya pesan "terlalu banyak
 * percobaan" juga tidak jadi oracle.
 */
export async function signInWithUsername(
  username: string,
  password: string,
  phone?: string,
  turnstileToken?: string
): Promise<ActionResult<{ role: UserRole; redirectTo: string }>> {
  const writeGate = requireWriteAccess();
  if ("error" in writeGate) return fail(writeGate.error);
  if (!isSupabaseConfigured()) return backendOffline();
  if (!isSupabaseAdminConfigured()) {
    // Pesan generik yang sama dengan kegagalan kredensial: status konfigurasi
    // internal tidak dibocorkan ke pemanggil anonim sebelum throttle.
    return fail("Username atau kata sandi salah.");
  }
  // Pemeriksa manusia (Turnstile) dipotong paling awal bila secret
  // Cloudflare terpasang: bot murah berhenti di sini sebelum ia bisa
  // menghabiskan kuota throttle atau memicu query profil apa pun.
  // Tanpa secret (demo lokal dan pilot sebelum kunci dipasang),
  // verifikasi dilewati di dalam verifyTurnstileToken.
  const turnstile = await verifyTurnstileToken(turnstileToken);
  if (!turnstile.ok) return fail(turnstile.error);
  // Throttle dipotong sebelum validasi format dan sebelum query profil, jadi
  // setiap permintaan yang sampai ke sini memotong satu kuota, apa pun hasilnya.
  // Kuncinya IP + username, jadi penyerang hanya mengunci dirinya sendiri.
  const throttled = await throttleCredential(username);
  if (throttled) return fail(throttled);

  const parsed = usernameSchema.safeParse(username);
  if (!parsed.success) return fail("Username atau kata sandi tidak valid.");
  // Payload Server Action bisa menyimpang tipenya (password null/objek dari
  // pemanggilan langsung), jadi bentuk diperiksa sebelum .length dibaca:
  // nilai bukan string berakhir sebagai kegagalan generik yang sama, bukan
  // TypeError tanpa penanganan.
  if (typeof password !== "string" || password.length < 8) {
    return fail("Username atau kata sandi tidak valid.");
  }

  const admin = createAdminClient();
  const { data: row, error: lookupError } = await admin
    .from("profiles")
    .select("email, role, phone_number")
    .eq("username", parsed.data)
    .maybeSingle();
  if (lookupError) return fail("Masuk sedang tidak dapat diproses. Coba lagi sebentar.");
  if (!row?.email) {
    // Username tidak ada: tetap lakukan verifikasi password setara biaya
    // terhadap alamat dummy, supaya jalur gagal-cepat ini tidak lebih
    // cepat daripada jalur kredensial salah dan tidak menjadi oracle
    // keberadaan username.
    const dummy = await createClient();
    await dummy.auth.signInWithPassword({
      email: "tidak-terdaftar@atcell.invalid",
      password,
    });
    return fail("Username atau kata sandi salah.");
  }

  // Nomor HP pelanggan yang tidak cocok tidak lagi gagal sebelum verifikasi
  // password. Hasilnya disimpan dan baru diterapkan SETELAH password
  // diverifikasi, sehingga waktu respons tidak membocorkan apakah nomor
  // kandidat terdaftar pada akun itu.
  let phoneMismatch = false;
  if (row.role === "customer") {
    const storedPhone = normalizePhoneNumber(row.phone_number);
    // Nomor lama bisa kosong atau berisi tanda baca saja. Nomor yang tidak
    // menghasilkan 9 sampai 15 digit tidak boleh mengunci akun: pelanggan
    // harus tetap bisa masuk dengan username + password, lalu melengkapi
    // nomornya di halaman akun. Nomor yang valid tetap wajib dicocokkan.
    const storedPhoneUsable = storedPhone.length >= 9 && storedPhone.length <= 15;
    if (storedPhoneUsable) {
      const suppliedPhone = normalizePhoneNumber(phone);
      phoneMismatch = !suppliedPhone || suppliedPhone !== storedPhone;
    }
  }

  const supabase = await createClient();
  const { data: authData, error } = await supabase.auth.signInWithPassword({
    email: row.email,
    password,
  });
  if (error) return fail("Username atau kata sandi salah.");
  if (phoneMismatch) {
    // Password benar tetapi nomor tidak cocok: sesi yang barusan diterbitkan
    // wajib dicabut sebelum gagal, supaya cookie terautentikasi tidak tertinggal.
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      await captureScrubbedAuthError(
        signOutError,
        "sign_out_after_phone_mismatch_failed"
      );
    }
    return fail("Username atau kata sandi salah.");
  }
  // Role dibaca untuk id user yang barusan login, dari hasil signIn itu
  // sendiri. Mengambil role langsung dari lookup username di atas tidak
  // dipakai karena ikatan identitasnya harus ke sesi yang terverifikasi,
  // bukan ke baris yang dicari lewat username. Cara lama memanggil
  // getCurrentProfile yang membayar satu getUser jaringan lagi plus
  // select bintang, padahal id dan sesi yang sama sudah ada di tangan.
  const { data: profileRow } = authData.user
    ? await supabase
        .from("profiles")
        .select("role")
        .eq("id", authData.user.id)
        .maybeSingle()
    : { data: null };
  if (!profileRow) {
    // Kredensial valid tanpa profil: cabut sesi yatim sebelum gagal (AUTH-08).
    const { error: orphanSignOutError } = await supabase.auth.signOut();
    if (orphanSignOutError) {
      await captureScrubbedAuthError(
        orphanSignOutError,
        "sign_out_orphan_session_failed"
      );
    }
    return fail("Username atau kata sandi salah.");
  }
  const role = profileRow.role as UserRole;
  const redirectTo =
    role === "admin"
      ? "/portal/dashboard"
      : role === "sales"
        ? "/portal/pos"
        : role === "technician"
          ? "/portal/service"
          : "/portal/account";
  revalidatePath("/portal", "layout");
  return ok({ role, redirectTo });
}

/**
 * Pendaftaran mandiri khusus pelanggan (etalase/akun). Staf dibuat via
 * inviteStaff.
 *
 * Endpoint ini terbuka untuk publik, jadi kuotanya dipotong per IP + email
 * yang dikirim, sama seperti login. Kalau tidak, siapa pun bisa membuat
 * account palsu terus-menerus sampai kuota Supabase habis.
 */
export async function signUpCustomer(input: {
  fullName: string;
  email: string;
  password: string;
  phoneNumber: string;
  turnstileToken?: string | null;
}): Promise<ActionResult<{ userId: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  if (!isSupabaseConfigured()) return backendOffline();
  // Pemeriksa manusia dipotong paling awal bila secret Cloudflare
  // terpasang, sama seperti login: endpoint publik ini tidak boleh bisa
  // dipakai membuat akun pelanggan massal oleh skrip.
  const turnstile = await verifyTurnstileToken(input?.turnstileToken);
  if (!turnstile.ok) return fail(turnstile.error);
  // Input bisa null/undefined dari pemanggilan Server Action langsung.
  // Email kandidat untuk throttle dibaca aman supaya bentuk menyimpang itu
  // tetap berakhir di safeParse di bawah, bukan TypeError pada akses properti.
  const throttled = await throttleCredential(input?.email ?? "");
  if (throttled) return fail(throttled);
  const parsed = customerSignUpSchema.safeParse(input);
  if (!parsed.success) return fail(pesanValidasiDariIssues(parsed.error.issues));
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
        phone_number: parsed.data.phoneNumber,
        // Email tetap identitas login Supabase, tapi portal memakai username.
        // Ini hanya petunjuk: trigger handle_new_user yang memutuskan kalau
        // username ini bentrok, lalu memakai fallback per-user.
        username: deriveUsernameFromEmail(parsed.data.email),
      },
    },
  });
  if (error || !data.user) return fail("Pendaftaran gagal. Periksa data dan coba lagi.");
  // Profil dibuat oleh trigger handle_new_user. Update profil dari client
  // tidak dilakukan di sini karena RLS sengaja tidak memberi hak update
  // profil sendiri; metadata Auth sudah membawa full_name awal.
  return ok({ userId: data.user.id });
}

/**
 * Domain email sintetis untuk akun pelanggan yang dibuat staf.
 *
 * Pelanggan tidak pernah melihat atau mengisi alamat ini. Supabase Auth tetap
 * membutuhkan email unik sebagai identitas login, jadi username yang sudah
 * unik dipetakan ke alamat yang tidak punya kotak masuk. Kalau nanti pemilik
 * ingin memberi email asli, alamat Auth bisa diperbarui tanpa mengubah
 * username pelanggan.
 */
const CUSTOMER_EMAIL_DOMAIN = "pelanggan.atcell.my.id";

function customerEmailFor(username: string): string {
  return `${username}@${CUSTOMER_EMAIL_DOMAIN}`;
}

/**
 * Admin atau sales membuat akun pelanggan tanpa meminta email.
 *
 * Alur ini sengaja tidak memakai signUpCustomer: signUpCustomer berjalan
 * dengan sesi anon, bisa mengirim email konfirmasi, dan tidak bisa menetapkan
 * peran. Di sini user dibuat lewat Admin API dengan email sudah terkonfirmasi,
 * lalu profil dikoreksi. Kalau koreksi profil gagal, user Auth baru dihapus
 * supaya tidak meninggalkan akun yatim yang tidak bisa dipakai siapa pun.
 */
export async function createCustomerAccount(input: {
  fullName: string;
  username: string;
  password: string;
  phoneNumber: string;
}): Promise<ActionResult<{ userId: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin", "sales"]);
  if ("error" in guard) return fail(guard.error);

  // Kuota per aktor sebelum Admin API disentuh, mengikuti pola
  // updateCustomerPassword: sesi staf yang bocor tidak bisa membuat akun
  // massal tanpa rem.
  const quota = consumeRateLimit(
    `staff-create-customer:${guard.profile.id}`,
    10,
    60_000
  );
  if (!quota.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${quota.retryAfterSeconds} detik.`
    );
  }
  const parsed = customerCreateSchema.safeParse(input);
  if (!parsed.success) {
    return fail(pesanValidasiDariIssues(parsed.error.issues));
  }
  if (!isSupabaseAdminConfigured()) {
    return fail("Kunci layanan server belum terpasang, tidak bisa membuat akun pelanggan. Hubungi pengelola server.");
  }

  const admin = createAdminClient();
  const email = customerEmailFor(parsed.data.username);
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      full_name: parsed.data.fullName,
      phone_number: parsed.data.phoneNumber,
      username: parsed.data.username,
    },
  });

  if (error || !data.user) {
    const message = error?.message.toLowerCase() ?? "";
    if (
      message.includes("already") ||
      message.includes("duplicate") ||
      message.includes("registered")
    ) {
      return fail("Username sudah dipakai. Coba username lain.");
    }
    return fail("Gagal membuat akun pelanggan. Periksa data dan coba lagi.");
  }

  const { data: updatedProfile, error: profileError } = await admin
    .from("profiles")
    .update({
      full_name: parsed.data.fullName,
      phone_number: parsed.data.phoneNumber,
      role: "customer",
      username: parsed.data.username,
      email,
    })
    .eq("id", data.user.id)
    .select("id")
    .maybeSingle();

  // Update yang tidak mengenai baris apa pun juga dianggap gagal. Tanpa
  // pemeriksaan ini, trigger profil yang tidak berjalan meninggalkan user Auth
  // tanpa profil, dan akun itu tidak bisa dipakai siapa pun.
  if (profileError || !updatedProfile) {
    // Jangan biarkan user Auth tanpa profil yang bisa dipakai. Kalau rollback
    // ikut gagal, pesan tetap tidak membocorkan detail internal.
    const rollback = await admin.auth.admin.deleteUser(data.user.id);
    if (rollback.error) {
      // Rollback gagal: nonaktifkan user supaya kredensialnya tidak bisa
      // dipakai masuk sebagai akun yatim di luar alur username.
      const { error: banError } = await admin.auth.admin.updateUserById(
        data.user.id,
        {
          ban_duration: "876000h",
        }
      );
      if (banError) {
        await captureScrubbedAuthError(
          banError,
          "ban_after_customer_create_rollback_failed"
        );
      }
    }
    // Username juga punya unique constraint sendiri. Kalau email Auth lolos
    // tetapi username sudah dipakai profil lain, beri pesan yang bisa
    // ditindaklanjuti, bukan "coba lagi" yang tidak akan pernah berhasil.
    if (profileError?.code === "23505") {
      return fail("Username sudah dipakai. Coba username lain.");
    }
    return fail("Akun pelanggan gagal disimpan. Coba lagi.");
  }

  revalidatePath("/portal/staff");
  revalidatePath("/portal/customers");
  revalidatePath("/portal/pos");
  return ok({ userId: data.user.id });
}

/**
 * Batas penggantian kata sandi pelanggan oleh staf, per profil staf dalam
 * satu menit.
 *
 * Aksi ini memakai service role, jadi tanpa kuota sebuah skrip yang menemukan
 * endpoint-nya bisa menghajar Auth terus-menerus. Kuncinya id profil staf,
 * bukan IP: staf satu toko yang berbagi alamat tidak boleh saling mengunci,
 * dan pelanggan tidak punya jalur ke aksi ini sama sekali.
 */
const CUSTOMER_PASSWORD_LIMIT = 10;
const CUSTOMER_PASSWORD_WINDOW_MS = 60_000;

/**
 * Admin atau sales mengganti kata sandi pelanggan.
 *
 * Kata sandi lama TIDAK bisa dilihat siapa pun: Supabase Auth hanya menyimpan
 * hash, dan halaman pembuatan akun pun menampilkan kata sandi sekali di akhir
 * pembuatan. Kebutuhan staf ("pelanggan lupa sandi") diselesaikan dengan
 * menetapkan kata sandi baru, lalu staf menyalinnya untuk diserahkan.
 *
 * Target divalidasi berupa profil ber-peran customer sebelum menyentuh Auth,
 * sehingga aksi ini tidak bisa dipakai sales untuk mengganti kata sandi akun
 * admin atau staf lain meski dipanggil langsung dari client.
 */
export async function updateCustomerPassword(
  userId: string,
  newPassword: string
): Promise<ActionResult<{ userId: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin", "sales"]);
  if ("error" in guard) return fail(guard.error);
  if (!isSupabaseAdminConfigured()) {
    return fail("Kunci layanan server belum terpasang, tidak bisa mengubah kata sandi. Hubungi pengelola server.");
  }
  // Kuota dipotong sebelum validasi dan query, sama seperti pola di
  // updateMyPhoneNumber, supaya percobaan tidak valid pun tetap terhitung.
  const verdict = consumeRateLimit(
    `customer-password:${guard.profile.id}`,
    CUSTOMER_PASSWORD_LIMIT,
    CUSTOMER_PASSWORD_WINDOW_MS
  );
  if (!verdict.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${verdict.retryAfterSeconds} detik.`
    );
  }
  const parsed = passwordSchema.safeParse(newPassword);
  if (!parsed.success) {
    return fail(pesanValidasiDariIssues(parsed.error.issues));
  }

  const db = getDb();
  if (!db) return backendOffline();
  const [target] = await db
    .select({ role: profiles.role })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  if (!target) return fail("Akun pelanggan tidak ditemukan. Muat ulang halaman lalu cari lagi.");
  if (target.role !== "customer") {
    return fail("Hanya kata sandi pelanggan yang bisa diubah dari halaman ini.");
  }

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, {
    password: parsed.data,
  });
  if (error) return fail("Gagal mengubah kata sandi. Coba lagi.");
  // Kata sandi baru saja diganti staf, kemungkinan karena akun tak lagi
  // aman di tangan pemiliknya. Cabut sesi lama target lewat endpoint admin
  // logout per-user GoTrue supaya sesi yang sudah berjalan tidak ikut
  // bertahan dengan kredensial lama. Ini best-effort: kegagalan endpoint
  // tidak menggagalkan reset yang sudah berhasil, dan secret tidak pernah
  // ikut ke respons atau log.
  try {
    const logoutResponse = await fetch(
      `${getSupabaseUrl()}/auth/v1/admin/users/${encodeURIComponent(userId)}/logout?scope=global`,
      {
        method: "POST",
        headers: {
          apikey: getSupabaseServiceRoleKey(),
          Authorization: `Bearer ${getSupabaseServiceRoleKey()}`,
        },
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!logoutResponse.ok) {
      // Hanya status yang dilaporkan, bukan body atau URL: respons endpoint
      // tidak perlu ikut ke log pihak ketiga. Pengguna tetap menerima
      // hasil reset yang sama karena pencabutan sesi memang best-effort.
      await captureScrubbedAuthError(
        new Error(
          `Endpoint logout admin membalas HTTP ${logoutResponse.status}`
        ),
        "customer_password_logout_http_error"
      );
    }
  } catch (logoutError) {
    await captureScrubbedAuthError(
      logoutError,
      "customer_password_logout_failed"
    );
    /* best-effort: reset kata sandi tetap berhasil tanpa pencabutan sesi */
  }
  return ok({ userId });
}

export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const supabase = await createClient();
  await supabase.auth.signOut();
}

/** Admin mengundang staf (sales/technician): buat user Auth + set peran. */
export async function inviteStaff(input: {
  fullName: string;
  email: string;
  username: string;
  password: string;
  phoneNumber: string;
  role: Exclude<UserRole, "customer">;
}): Promise<ActionResult<{ userId: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin"]);
  if ("error" in guard) return fail(guard.error);
  const quota = consumeRateLimit(
    `staff-invite:${guard.profile.id}`,
    5,
    60_000
  );
  if (!quota.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${quota.retryAfterSeconds} detik.`
    );
  }
  const parsed = staffInviteSchema.safeParse(input);
  if (!parsed.success) return fail(pesanValidasiDariIssues(parsed.error.issues));
  if (!isSupabaseAdminConfigured()) {
    return fail("Kunci layanan server belum terpasang, tidak bisa mengundang akun baru. Hubungi pengelola server.");
  }
  const admin = createAdminClient();
  // Peran pemanggil bisa saja diturunkan setelah guard awal (atau sesi
  // berubah di celah antara guard dan Admin API service-role ini), jadi
  // profil pemanggil ditegaskan ulang tepat sebelum createUser. Pesan
  // penolakannya sengaja sama persis dengan guard awal.
  const recheck = await requireRole(["admin"]);
  if ("error" in recheck) return fail(recheck.error);
  const { data, error } = await admin.auth.admin.createUser({
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      full_name: parsed.data.fullName,
      phone_number: parsed.data.phoneNumber,
      username: parsed.data.username,
    },
  });
  if (error || !data.user) return fail("Gagal membuat akun. Periksa email lalu coba lagi.");
  const { data: updatedProfile, error: roleError } = await admin
    .from("profiles")
    .update({
      full_name: parsed.data.fullName,
      phone_number: parsed.data.phoneNumber,
      role: parsed.data.role,
      username: parsed.data.username,
      email: parsed.data.email,
    })
    .eq("id", data.user.id)
    .select("id")
    .maybeSingle();
  if (roleError || !updatedProfile) {
    // Sama seperti createCustomerAccount: user Auth tanpa profil yang benar
    // tidak bisa dipakai, jadi jangan ditinggalkan sebagai akun yatim.
    const rollbackStaff = await admin.auth.admin.deleteUser(data.user.id);
    if (rollbackStaff.error) {
      const { error: banError } = await admin.auth.admin.updateUserById(
        data.user.id,
        {
          ban_duration: "876000h",
        }
      );
      if (banError) {
        await captureScrubbedAuthError(
          banError,
          "ban_after_staff_create_rollback_failed"
        );
      }
    }
    return fail("Gagal membuat akun. Periksa data lalu coba lagi.");
  }
  revalidatePath("/portal/staff");
  return ok({ userId: data.user.id });
}

/**
 * Pengguna yang sedang masuk mengisi nomor teleponnya sendiri.
 *
 * Sebelumnya tidak ada jalur sama sekali untuk mengisi phone_number: form
 * tambah staf menerima kolom itu, tapi tidak ada aksi maupun form untuk
 * mengubahnya setelah akun dibuat. Akibatnya semua profil hasil seed DAN semua
 * staf yang dibuat Admin tanpa nomor tetap kosong selamanya, dan halaman
 * portal/staff menampilkan "-" yang terbaca seperti bug bukan seperti data yang
 * belum ada.
 *
 * Id profil diambil dari sesi, bukan dari argumen, jadi aksi ini tidak punya
 * cara untuk menulis baris orang lain meski dipanggil langsung. Peran apa pun
 * boleh memanggilnya, termasuk pelanggan, karena nomor kontak adalah miliknya
 * sendiri. Kolomnya boleh dikosongkan lagi: staff lama yang sudah tidak ada di
 * toko lebih baik kosong daripada menampilkan nomor yang sudah tidak berlaku.
 */
/**
 * Batas penggantian nomor telepon sendiri, per profil dalam satu menit.
 *
 * Aksi ini hanya menyentuh baris milik pemanggil, jadi yang dibatasi bukan
 * enumerasi melainkan pemakaian tak wajar (klik ganda, skrip yang menemukan
 * endpoint). Kuncinya id profil, bukan IP, supaya staf satu kantor yang
 * berbagi alamat tidak saling mengunci. Sepuluh kali semenit jauh di atas
 * kebutuhan mengisi form.
 */
const PHONE_PER_PROFILE_LIMIT = 10;
const PHONE_PER_PROFILE_WINDOW_MS = 60_000;

export async function updateMyPhoneNumber(
  raw: string
): Promise<ActionResult<{ phoneNumber: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin", "sales", "technician", "customer"]);
  if ("error" in guard) return fail(guard.error);
  // Kuota dipotong sebelum validasi dan query, jadi percobaan dengan format
  // salah pun tetap terhitung dan endpoint tidak bisa dipakai sebagai alat
  // tulis berulang.
  const verdict = consumeRateLimit(
    `phone-profile:${guard.profile.id}`,
    PHONE_PER_PROFILE_LIMIT,
    PHONE_PER_PROFILE_WINDOW_MS
  );
  if (!verdict.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${verdict.retryAfterSeconds} detik.`
    );
  }
  const parsed = phoneSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(pesanValidasiDariIssues(parsed.error.issues));
  }
  const db = getDb();
  if (!db) return backendOffline();
  const [updated] = await db
    .update(profiles)
    .set({ phoneNumber: parsed.data })
    .where(eq(profiles.id, guard.profile.id))
    .returning({ phoneNumber: profiles.phoneNumber });
  if (!updated) return fail("Profil akun tidak ditemukan. Muat ulang halaman lalu coba lagi.");
  // Halaman staf membaca phone_number milik orang lain, jadi ikut disegarkan
  // supaya nomor baru langsung terlihat di sana.
  revalidatePath("/portal/staff");
  revalidatePath("/portal/account");
  return ok({ phoneNumber: updated.phoneNumber });
}

/** Pesan yang sama untuk kedua jalur supaya keduanya mudah dibaca. */
const PESAN_SISA_ADMIN = "Minimal harus ada satu admin yang tersisa.";

/**
 * Admin mengubah peran / menonaktifkan staf (nonaktif = hapus user Auth).
 *
 * Peran dari client tidak dipercaya: tipe UserRole dihapus saat runtime, jadi
 * nilai role di sini bisa berisi apa saja sampai dicek staffRoleSchema.
 */
export async function updateStaffRole(
  userId: string,
  role: UserRole
): Promise<ActionResult<{ userId: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin"]);
  if ("error" in guard) return fail(guard.error);
  if (guard.profile.id === userId) return fail("Tidak bisa mengubah peran akun sendiri.");
  const parsed = staffRoleSchema.safeParse(role);
  if (!parsed.success) return fail("Peran tidak dikenal.");
  const db = getDb();
  if (!db) return backendOffline();
  try {
    // Hitung sisa admin dan update dalam satu transaction dengan baris
    // admin dikunci (FOR UPDATE, urutan id selalu sama): dua sesi admin
    // yang bersamaan tidak bisa sama-sama membaca sisa 2 lalu sama-sama
    // men-downgrade admin berbeda sampai menyisakan 0.
    const result = await db.transaction(async (tx) => {
      await setAuditActor(tx, guard.profile.id);
      const adminRows = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, "admin"))
        .orderBy(asc(profiles.id))
        .for("update");
      const [target] = await tx
        .select({ role: profiles.role })
        .from(profiles)
        .where(eq(profiles.id, userId))
        .limit(1)
        .for("update");
      if (!target) {
        return { error: "Akun tidak ditemukan. Muat ulang halaman lalu cari lagi." } as const;
      }
      // requireRole membaca peran pemanggil SEBELUM transaksi. Admin kedua
      // bisa saja menurunkannya di celah itu; himpunan baris admin yang kini
      // terkunci adalah sumber yang lebih segar, jadi keanggotaan pemanggil
      // ditegaskan lagi di sini sebelum tulisan apa pun.
      if (!adminRows.some((r) => r.id === guard.profile.id)) {
        return { error: "Sesi Anda sudah bukan admin. Muat ulang halaman lalu coba lagi." } as const;
      }
      // Admin terakhir yang kehilangan peran mengunci semua orang dari portal,
      // dan pemulihannya butuh tulis langsung ke database. Jadi ditolak di sini.
      if (
        wouldLeaveNoAdmin({
          adminCount: adminRows.length,
          targetIsAdmin: target.role === "admin",
          nextIsAdmin: parsed.data === "admin",
        })
      ) {
        return { error: PESAN_SISA_ADMIN } as const;
      }
      const [updated] = await tx
        .update(profiles)
        .set({ role: parsed.data })
        .where(eq(profiles.id, userId))
        .returning({ id: profiles.id });
      if (!updated) {
        return { error: "Akun tidak ditemukan. Muat ulang halaman lalu cari lagi." } as const;
      }
      return { error: null } as const;
    });
    if (result.error) return fail(result.error);
  } catch {
    return fail("Gagal mengubah peran. Coba lagi.");
  }
  revalidatePath("/portal/staff");
  return ok({ userId });
}

export async function deactivateStaff(userId: string): Promise<ActionResult<{ userId: string }>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin"]);
  if ("error" in guard) return fail(guard.error);
  if (guard.profile.id === userId) return fail("Tidak bisa menonaktifkan akun sendiri.");
  if (!isSupabaseAdminConfigured()) {
    return fail("Kunci layanan server belum terpasang, tidak bisa menonaktifkan akun. Hubungi pengelola server.");
  }
  const db = getDb();
  if (!db) return backendOffline();
  // Menonaktifkan berarti perannya hilang, jadi jalur ini juga harus menjaga
  // minimal satu admin: mengunci semua orang dari portal hanya dipulihkan
  // lewat tulis langsung ke database. Kunci baris transaksi hanya bertahan
  // sampai commit, jadi celah antara commit dan deleteUser ditutup dengan
  // reservasi: peran target admin diturunkan di dalam transaksi yang sama,
  // sehingga penonaktifan bersamaan membaca jumlah yang sudah berkurang.
  // Bila deleteUser gagal, peran asal dikembalikan.
  try {
    const admin = createAdminClient();
    // Pemeriksaan admin terakhir tetap di dalam transaksi yang mengunci baris,
    // tetapi deleteUser dipindah ke luarnya: auth.users cascade ke profiles,
    // jadi GoTrue akan menunggu baris yang justru dikunci transaksi ini dan
    // kedua sisi saling menunggu. Penghapusan Auth juga tidak bisa di-rollback,
    // sehingga tidak boleh berada di dalam transaksi yang masih bisa gagal.
    const check = await db.transaction(async (tx) => {
      await setAuditActor(tx, guard.profile.id);
      const adminRows = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, "admin"))
        .orderBy(asc(profiles.id))
        .for("update");
      const [target] = await tx
        .select({ role: profiles.role })
        .from(profiles)
        .where(eq(profiles.id, userId))
        .limit(1)
        .for("update");
      if (!target) {
        return {
          error: "Akun tidak ditemukan. Muat ulang halaman lalu cari lagi.",
          roleAsal: null,
        } as const;
      }
      // Alasan yang sama seperti updateStaffRole: peran pemanggil dibaca
      // sebelum transaksi, jadi ditegaskan ulang dari baris admin terkunci
      // sebelum reservasi atau deleteUser apa pun.
      if (!adminRows.some((r) => r.id === guard.profile.id)) {
        return {
          error: "Sesi Anda sudah bukan admin. Muat ulang halaman lalu coba lagi.",
          roleAsal: target.role,
        } as const;
      }
      if (
        wouldLeaveNoAdmin({
          adminCount: adminRows.length,
          targetIsAdmin: target.role === "admin",
          nextIsAdmin: false,
        })
      ) {
        return { error: PESAN_SISA_ADMIN, roleAsal: target.role } as const;
      }
      // Reservasi sebelum commit melepas kunci: target tidak lagi terhitung
      // admin untuk transaksi bersamaan berikutnya. "customer" adalah peran
      // paling sempit; akun hanya hidup dalam keadaan ini sampai deleteUser
      // selesai atau peran asalnya dikembalikan.
      if (target.role === "admin") {
        await tx
          .update(profiles)
          .set({ role: "customer" })
          .where(eq(profiles.id, userId));
      }
      return { error: null, roleAsal: target.role } as const;
    });
    if (check.error) return fail(check.error);
    let deleteError: unknown = null;
    try {
      deleteError = (await admin.auth.admin.deleteUser(userId)).error;
    } catch (deleteErr) {
      deleteError = deleteErr;
    }
    if (deleteError) {
      // Penghapusan gagal: kembalikan peran asal HANYA bila keadaan
      // reservasi masih persis seperti yang dibuat transaksi utama
      // (roleAsal admin dan role sekarang masih customer). Syarat ganda
      // ini mencegah restore menimpa perubahan sah yang terjadi selama
      // jendela deleteUser, dan non-admin tidak pernah direservasi
      // sehingga tidak pernah direstore. Transaksi singkat dengan
      // setAuditActor supaya trigger audit mencatat aktor pemulihan,
      // sama seperti reservasi. Best-effort: profil yang sudah hilang
      // membuat update menyentuh nol baris.
      const roleAsal = check.roleAsal;
      if (roleAsal === "admin") {
        try {
          await db.transaction(async (tx) => {
            await setAuditActor(tx, guard.profile.id);
            await tx
              .update(profiles)
              .set({ role: roleAsal })
              .where(
                and(eq(profiles.id, userId), eq(profiles.role, "customer"))
              );
          });
        } catch {
          /* profil sudah hilang; tidak ada yang perlu dipulihkan */
        }
      }
      return fail("Gagal menonaktifkan akun. Coba lagi.");
    }
  } catch {
    return fail("Gagal menonaktifkan akun. Coba lagi.");
  }
  revalidatePath("/portal/staff");
  return ok({ userId });
}

/** Daftar staf untuk halaman portal/staff (admin saja). */
export async function listStaff() {
  const guard = await requireRole(["admin"]);
  if ("error" in guard) return fail(guard.error);
  const db = getDb();
  if (!db) return backendOffline();
  const [rows] = await dbBatch([
    () =>
      db
        .select({
          id: profiles.id,
          fullName: profiles.fullName,
          role: profiles.role,
          phoneNumber: profiles.phoneNumber,
          username: profiles.username,
          createdAt: profiles.createdAt,
        })
        .from(profiles)
        .orderBy(desc(profiles.createdAt)),
  ]);
  return ok(
    rows.map((p) => ({
      id: p.id,
      full_name: p.fullName,
      role: p.role,
      phone_number: p.phoneNumber,
      username: p.username,
      created_at: p.createdAt instanceof Date ? p.createdAt.toISOString() : String(p.createdAt),
    }))
  );
}
