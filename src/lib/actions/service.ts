"use server";

import { isDeepStrictEqual } from "node:util";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { profiles, serviceTickets, type ServiceTicketRow } from "@/db/schema";
import {
  TICKET_CODE_EXAMPLE,
  createTicketSchema,
  fotoEksternalBaru,
  isAllowedTransition,
  ticketCodeSchema,
  type CreateTicketInput,
  updateTicketSchema,
  type UpdateTicketInput,
} from "@/lib/validations";
import { pickClientIp } from "@/lib/client-ip";
import { consumeRateLimit, refundRateLimit } from "@/lib/rate-limit";
import type { RepairStatus, ServiceTicket } from "@/types";
import { mapDrizzleServiceTicket } from "./_ticket-mappers";
import {
  backendOffline,
  fail,
  ok,
  pesanValidasiDariIssues,
  requireRole,
  requireWriteAccess,
  setAuditActor,
  toISO,
  toNumber,
  type ActionResult,
} from "./_helpers";

type TicketUpdateResult =
  | { error: string; updated?: never }
  | { error?: never; updated: ServiceTicketRow };

/* Label status reparasi berbahasa Indonesia untuk pesan error, sama dengan
   label di halaman meja kerja servis. Nilai enum mentah ("in_progress")
   tidak boleh tampil di kalimat untuk staf. */
const LABEL_STATUS_REPAIR: Record<string, string> = {
  received: "Diterima",
  diagnosing: "Pengecekan komponen",
  waiting_approval: "Menunggu persetujuan biaya",
  in_progress: "Sedang dikerjakan",
  testing: "Uji fungsi QC",
  completed: "Selesai reparasi",
  picked_up: "Sudah diambil pelanggan",
  cancelled: "Dibatalkan",
};


/** Daftarkan tiket servis masuk (kasir/teknisi). Kode dibuat trigger DB. FR-B-01. */
export async function createTicket(raw: CreateTicketInput): Promise<ActionResult<ServiceTicket>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin", "sales", "technician"]);
  if ("error" in guard) return fail(guard.error);
  const parsed = createTicketSchema.safeParse(raw);
  if (!parsed.success) return fail(pesanValidasiDariIssues(parsed.error.issues));
  const v = parsed.data;
  const db = getDb();
  if (!db) return backendOffline();
  if (fotoEksternalBaru(v.photoUrls, null)) {
    return fail("Foto tiket harus diunggah lewat penyimpanan toko, bukan URL luar.");
  }
  try {
    // ticketCode dikosongkan: kolomnya tidak punya DEFAULT di DB, jadi nilai
    // kosong dikirim eksplisit dan trigger SQL yang menggantinya dengan
    // SRV-YYYYMMDD-XXXXXXXX secara atomik.
    // technicianId harus menunjuk profil berperan technician, bukan UUID
    // arbitrer dari payload. Tanpa pemeriksaan ini tiket bisa ditugaskan ke
    // pelanggan/admin dan merusak laporan performa.
    if (v.technicianId) {
      const [target] = await db
        .select({ role: profiles.role })
        .from(profiles)
        .where(eq(profiles.id, v.technicianId))
        .limit(1);
      if (!target || target.role !== "technician") {
        return fail("Teknisi yang dipilih tidak valid.");
      }
    }
    const [created] = await db
      .insert(serviceTickets)
      .values({
        ticketCode: "",
        customerName: v.customerName,
        customerPhone: v.customerPhone,
        deviceModel: v.deviceModel,
        deviceName: v.deviceName ?? v.deviceModel,
        imeiOrSn: v.imeiOrSn,
        issueNotes: v.issueNotes,
        problemDescription: v.issueNotes,
        technicianId:
          v.technicianId ?? (guard.profile.role === "technician" ? guard.profile.id : null),
        photoUrls: v.photoUrls,
      })
      .returning();
    if (!created) return fail("Gagal membuat tiket servis. Coba lagi.");
    revalidatePath("/portal/service");
    return ok(mapDrizzleServiceTicket(created));
  } catch {
    return fail("Gagal membuat tiket servis. Coba lagi.");
  }
}

/**
 * Update progres + biaya tiket. Transisi status divalidasi sesuai REPAIR_FLOW (FR-B-02);
 * total_fee selalu = sparepart + labor agar konsisten (FR-B-03).
 */
export async function updateTicket(raw: UpdateTicketInput): Promise<ActionResult<ServiceTicket>> {
  const write = requireWriteAccess();
  if ("error" in write) return fail(write.error);
  const guard = await requireRole(["admin", "technician", "sales"]);
  if ("error" in guard) return fail(guard.error);
  const parsed = updateTicketSchema.safeParse(raw);
  if (!parsed.success) return fail(pesanValidasiDariIssues(parsed.error.issues));
  const v = parsed.data;
  const db = getDb();
  if (!db) return backendOffline();

  try {
    const result = (await db.transaction(async (tx) => {
      // Aktor ditulis ke transaction-local supaya trigger audit tahu siapa yang
      // mengubah status tiket (NFR-07). Harus di dalam transaction yang sama.
      await setAuditActor(tx, guard.profile.id);
      // Lock baris sampai update selesai. Dua teknisi tidak dapat membaca
      // status lama lalu menimpa perubahan satu sama lain.
      const [current] = await tx
        .select({
          status: serviceTickets.repairStatus,
          sparepart: serviceTickets.sparepartFee,
          labor: serviceTickets.laborFee,
          technician: serviceTickets.technicianId,
          breakdown: serviceTickets.costBreakdown,
          notes: serviceTickets.technicianNotes,
          warranty: serviceTickets.warrantyDays,
          photoUrls: serviceTickets.photoUrls,
          completedAt: serviceTickets.completedAt,
        })
        .from(serviceTickets)
        .where(eq(serviceTickets.id, v.ticketId))
        .for("update");
      if (!current) return { error: "Tiket tidak ditemukan. Muat ulang halaman lalu cari lagi, data mungkin sudah berubah." } as const;

      const from = current.status as RepairStatus;
      if (v.repairStatus !== from && !isAllowedTransition(from, v.repairStatus)) {
        return {
          error: `Perubahan status dari ${LABEL_STATUS_REPAIR[from]} ke ${LABEL_STATUS_REPAIR[v.repairStatus]} tidak diizinkan. Ikuti urutan status reparasi yang berlaku.`,
        } as const;
      }
      // Hanya teknisi/admin yang boleh mengubah biaya dan status pengerjaan.
      // Guard sales diperluas ke seluruh kolom hasil pengerjaan, bukan hanya
      // fee dan status: costBreakdown tercetak di nota dan warrantyDays
      // menentukan masa garansi.
      // Form selalu mengirim semua field, jadi sales tidak boleh ditolak
      // hanya karena field-nya hadir. Yang dilarang adalah MENGUBAH nilai
      // kolom hasil pengerjaan; nilai yang sama dengan yang tersimpan lolos.
      const angkaBerubah = (baru: number | undefined, lama: unknown) =>
        baru !== undefined && baru !== Number(lama);
      const breakdownBaru =
        v.costBreakdown && v.costBreakdown.length > 0 ? v.costBreakdown : null;
      const breakdownLama = (current.breakdown as unknown[] | null) ?? null;
      if (
        guard.profile.role === "sales" &&
        (angkaBerubah(v.sparepartFee, current.sparepart) ||
          angkaBerubah(v.laborFee, current.labor) ||
          v.repairStatus !== from ||
          !isDeepStrictEqual(breakdownBaru, breakdownLama) ||
          (v.technicianNotes ?? "") !== (current.notes ?? "") ||
          angkaBerubah(v.warrantyDays, current.warranty) ||
          (v.technicianId !== undefined && v.technicianId !== current.technician))
      ) {
        return {
          error: "Sales hanya boleh mencatat tiket masuk, bukan mengubah biaya atau status pengerjaan.",
        } as const;
      }
      // Teknisi hanya mengerjakan tiket yang ditugaskan kepadanya. Tiket
      // tanpa teknisi boleh diambil alih oleh teknisi mana pun yang membuka.
      if (
        guard.profile.role === "technician" &&
        current.technician &&
        current.technician !== guard.profile.id
      ) {
        return { error: "Tiket ini ditugaskan ke teknisi lain." } as const;
      }
      // Pergantian penugasan hanya oleh admin, dan targetnya wajib teknisi.
      if (v.technicianId !== undefined && guard.profile.role !== "admin") {
        return { error: "Hanya Admin yang boleh menugaskan teknisi." } as const;
      }
      if (v.technicianId) {
        const [target] = await tx
          .select({ role: profiles.role })
          .from(profiles)
          .where(eq(profiles.id, v.technicianId))
          .limit(1);
        if (!target || target.role !== "technician") {
          return { error: "Teknisi yang dipilih tidak valid." } as const;
        }
      }

      // FR-B-04: unit hanya boleh diserahkan setelah petugas memastikan nota
      // servis asli ditunjukkan pemilik. REPAIR_FLOW hanya mengizinkan
      // picked_up dari completed, jadi gerbang ini tepat di serah terima.
      if (
        v.repairStatus === "picked_up" &&
        from !== "picked_up" &&
        v.notaConfirmed !== true
      ) {
        return {
          error: "Centang konfirmasi nota servis sebelum menyerahkan unit ke pelanggan.",
        } as const;
      }

      const sparepart = v.sparepartFee ?? toNumber(current.sparepart);
      const labor = v.laborFee ?? toNumber(current.labor);
      // Rincian biaya (bila diisi) harus berjumlah sama dengan fee yang
      // menggerakkan total_fee, supaya pelanggan tidak melihat angka
      // yang berbeda antara rincian dan total. Rincian kosong adalah
      // kontrak lama yang dijanjikan UI servis: nota hanya menampilkan
      // baris total, dan fee tetap otoritatif, jadi tiket lama berfee
      // tanpa rincian tidak boleh terkunci tidak bisa disimpan sama sekali.
      if (v.costBreakdown !== undefined && v.costBreakdown.length > 0) {
        const jumlahRincian = v.costBreakdown.reduce((acc, item) => acc + item.cost, 0);
        if (jumlahRincian !== sparepart + labor) {
          return {
            error: "Rincian biaya harus berjumlah sama dengan biaya sparepart dan jasa.",
          } as const;
        }
      } else if (v.sparepartFee !== undefined || v.laborFee !== undefined) {
        // Fee berubah tanpa rincian baru: rincian tersimpan bisa basi dan
        // akan tercetak di nota dengan angka lama. Tolak sampai rincian
        // dikirim ulang yang cocok dengan fee efektif.
        const tersimpan = (current.breakdown ?? []) as Array<{ cost: number }>;
        const jumlahTersimpan = tersimpan.reduce((acc, item) => acc + item.cost, 0);
        if (tersimpan.length > 0 && jumlahTersimpan !== sparepart + labor) {
          return {
            error: "Rincian biaya tersimpan tidak cocok dengan fee baru. Kirim ulang rincian biaya.",
          } as const;
        }
      }
      if (fotoEksternalBaru(v.photoUrls, current.photoUrls)) {
        return {
          error: "Foto tiket harus diunggah lewat penyimpanan toko, bukan URL luar baru.",
        } as const;
      }
      const [updated] = await tx
        .update(serviceTickets)
        .set({
          repairStatus: v.repairStatus,
          sparepartFee: String(sparepart),
          laborFee: String(labor),
          totalFee: String(sparepart + labor),
          // FR-B-04: waktu serah terima dicatat sekali saat transisi ke
          // picked_up. Trigger DB menyetempel juga sebagai jaring pengaman
          // untuk jalur non-aplikasi, dan coalesce-nya tidak menimpa nilai
          // yang sudah ada.
          ...(v.repairStatus === "picked_up" && from !== "picked_up"
            ? { pickedUpAt: new Date() }
            : {}),
          // D2: waktu selesai dicatat saat transisi masuk completed, bukan
          // saat picked_up. Hanya diisi bila masih kosong: trigger DB
          // memakai coalesce yang sama, jadi aba testing yang kembali ke
          // completed tidak menggeser stempel pertama. Transisi keluar ke
          // picked_up tidak menghapusnya, sama seperti trigger.
          ...(v.repairStatus === "completed" &&
          from !== "completed" &&
          !current.completedAt
            ? { completedAt: new Date() }
            : {}),
          ...(v.technicianId !== undefined ? { technicianId: v.technicianId } : {}),
          ...(v.technicianNotes !== undefined ? { technicianNotes: v.technicianNotes } : {}),
          ...(v.warrantyDays !== undefined ? { warrantyDays: v.warrantyDays } : {}),
          ...(v.costBreakdown !== undefined ? { costBreakdown: v.costBreakdown } : {}),
          ...(v.photoUrls !== undefined ? { photoUrls: v.photoUrls } : {}),
        })
        .where(eq(serviceTickets.id, v.ticketId))
        .returning();
      if (!updated) return { error: "Tiket tidak ditemukan. Muat ulang halaman lalu cari lagi, data mungkin sudah berubah." } as const;
      return { updated } as const;
    })) as TicketUpdateResult;
    if (result.error || !result.updated) {
      return fail(result.error ?? "Tiket tidak ditemukan. Muat ulang halaman lalu cari lagi, data mungkin sudah berubah.");
    }
    revalidatePath("/portal/service");
    revalidatePath("/portal/dashboard");
    return ok(mapDrizzleServiceTicket(result.updated));
  } catch {
    return fail("Gagal memperbarui tiket servis. Coba lagi.");
  }
}

/** Daftar tiket untuk meja kerja (filter status/teknisi opsional). */
export async function listTickets(opts?: {
  status?: RepairStatus;
  technicianId?: string;
  limit?: number;
}): Promise<ActionResult<ServiceTicket[]>> {
  const guard = await requireRole(["admin", "sales", "technician"]);
  if ("error" in guard) return fail(guard.error);
  // Panjang dua filter dibatasi supaya string bebas yang sangat panjang tidak
  // ikut masuk ke query. Nilai di luar enum atau di luar format uuid tidak
  // akan match apa pun juga.
  if (opts?.status && opts.status.length > 20) return fail("Filter status tidak valid.");
  if (opts?.technicianId && opts.technicianId.length > 64) {
    return fail("Filter teknisi tidak valid.");
  }
  const db = getDb();
  if (!db) return backendOffline();
  // Pola yang sama seperti inventory: kumpulkan filter yang diisi,
  // .where(undefined) artinya tanpa filter.
  const filters = [
    opts?.status ? eq(serviceTickets.repairStatus, opts.status) : undefined,
    opts?.technicianId ? eq(serviceTickets.technicianId, opts.technicianId) : undefined,
  ].filter((c) => c !== undefined);
  try {
    const rows = await db
      .select()
      .from(serviceTickets)
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(desc(serviceTickets.updatedAt))
      .limit(Math.min(Math.max(opts?.limit ?? 200, 1), 200));
    return ok(rows.map(mapDrizzleServiceTicket));
  } catch {
    return fail("Gagal memuat tiket servis. Coba lagi.");
  }
}

/**
 * Pelacakan mandiri TANPA login (halaman /[locale]/tracking).
 * Hanya status, model, dan identifier masked yang dikembalikan. Data PII,
 * keluhan, foto, dan biaya tidak boleh keluar dari boundary publik.
 * PRD Bab 7 poin 4.
 */
type PublicTicketRow = {
  ticketCode: string;
  deviceModel: string;
  imeiOrSn: string;
  repairStatus: RepairStatus;
  warrantyDays: number;
  pickedUpAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type PublicTrackingResult = {
  ticket_code: string;
  device_model: string;
  imei_or_sn: string;
  repair_status: RepairStatus;
  warranty_days: number;
  picked_up_at: string | null;
  created_at: string;
  updated_at: string;
};

/**
 * Lacak servis tanpa login. Endpoint ini terbuka untuk publik, jadi kuota
 * ditegakkan tiga lapis: per IP, per kode resi, dan satu plafon global.
 * Tanpa ini, siapa pun bisa menyapu seluruh kode resi satu tanggal hanya
 * dengan menebak.
 */
const TRACKING_PER_IP_LIMIT = 10;
const TRACKING_PER_IP_WINDOW_MS = 60_000;
/**
 * Per kode resi, bukan per alamat. Satu kode yang dielabui dari 500 alamat
 * harus tetap tertahan, dan inilah lapisan yang membuatnya tidak mungkin
 * hanya karena penyerang punya banyak IP. Nilainya sama dengan batas per IP
 * karena pemakaian sahnya juga sama: satu orang memanggil kodenya sendiri
 * beberapa kali dalam seb menit.
 */
const TRACKING_PER_CODE_LIMIT = 10;
const TRACKING_PER_CODE_WINDOW_MS = 60_000;
/**
 * Lapisan ketiga: plafon tebakan untuk SELURUH toko, jadi tidak lagi ikut
 * jumlah alamat yang dipunyai penyerang.
 *
 * Bucket ini dipotong sebelum query, lalu dikembalikan lewat refundRateLimit
 * begitu query mengembalikan hasil. Efek bersihnya: kuota ini hanya menghitung
 * kode yang SALAH. Pelanggan yang mengetik kode resinya sendiri selalu kena
 * hasil, jadi kuotanya selalu dikembalikan dan tidak pernah bisa dikunci
 * oleh penyerang yang menyapu kode lain.
 *
 * Bucket global versi lama, 200 permintaan per menit, tidak hilang begitu
 * saja. Ia tetap ada, hanya bentuknya yang diperbaiki: sekarang jadi 60
 * tebakan salah per menit untuk seluruh toko, dan tebakan itu tidak bisa
 * dikalikan jumlah IP.
 *
 * Konsekuensinya harus disebut terang: penyerang masih bisa menguras 60
 * request per menit untuk membuat SEMUA lacak resi gagal selama jendela itu.
 * Itu harga yang dibayar supaya enumerasi tidak lagi diskalakan dengan IP.
 * Dipilih sisi mana, dan kenapa: enumerasi dibatasi mutlak, bukan dibuang.
 * Kalau lapisan ini dibuang saja, penyapu dengan 20 IP langsung mendapat 200
 * tebakan per menit dan ruang 2^40 jadi soal waktu. Dengan 60 per menit,
 * ruang 2^40 butuh sekitar 20.000 tahun, dan ruang 4 digit versi lama yang
 * 10.000 kode butuh sekitar 2,8 jam.
 */
const TRACKING_GLOBAL_GUESS_LIMIT = 60;
const TRACKING_GLOBAL_GUESS_WINDOW_MS = 60_000;
const TRACKING_GLOBAL_GUESS_KEY = "track-global-guess";

/**
 * Pembaca IP pengunjung untuk menjadi kunci rate limit. Logikanya sama
 * dengan yang dipakai login, di src/lib/client-ip.ts, supaya keduanya tidak
 * bisa berbeda. Kalau headernya hilang, semua permintaan digabung ke satu
 * kunci global, yang membuat batasnya lebih ketat, bukan lebih longgar.
 */
async function getTrackingClientId(): Promise<string> {
  return pickClientIp(await headers());
}

export async function trackTicketPublic(rawCode: string): Promise<
  ActionResult<PublicTrackingResult>
> {
  const clientId = await getTrackingClientId();
  const perIp = consumeRateLimit(
    `track-ip:${clientId}`,
    TRACKING_PER_IP_LIMIT,
    TRACKING_PER_IP_WINDOW_MS
  );
  if (!perIp.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${perIp.retryAfterSeconds} detik.`
    );
  }

  // Format dicek lebih dulu supaya kunci per-kode memakai kode yang sudah
  // dinormalisasi: huruf besar dan spasi rapi. Input tetap saja terpotong
  // kuota per IP di atas, jadi percobaan dengan format salah tidak gratis.
  const parsed = ticketCodeSchema.safeParse(rawCode);
  if (!parsed.success) {
    return fail(`Format kode tiket salah. Contoh: ${TICKET_CODE_EXAMPLE}.`);
  }

  const perCode = consumeRateLimit(
    `track-code:${parsed.data}`,
    TRACKING_PER_CODE_LIMIT,
    TRACKING_PER_CODE_WINDOW_MS
  );
  if (!perCode.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${perCode.retryAfterSeconds} detik.`
    );
  }

  // Plafon global. Dipotong di sini, sebelum query, supaya batas tebakan
  // berlaku; dikembalikan di bawah begitu kodenya ternyata terdaftar.
  const globalGuess = consumeRateLimit(
    TRACKING_GLOBAL_GUESS_KEY,
    TRACKING_GLOBAL_GUESS_LIMIT,
    TRACKING_GLOBAL_GUESS_WINDOW_MS
  );
  if (!globalGuess.allowed) {
    return fail(
      `Terlalu banyak percobaan. Coba lagi dalam ${globalGuess.retryAfterSeconds} detik.`
    );
  }
  const db = getDb();
  if (!db) return fail("Backend Supabase belum dikonfigurasi. Coba lagi nanti.");
  let t: PublicTicketRow | undefined;
  try {
    [t] = await db
      .select({
        ticketCode: serviceTickets.ticketCode,
        deviceModel: serviceTickets.deviceModel,
        imeiOrSn: serviceTickets.imeiOrSn,
        repairStatus: serviceTickets.repairStatus,
        warrantyDays: serviceTickets.warrantyDays,
        pickedUpAt: serviceTickets.pickedUpAt,
        createdAt: serviceTickets.createdAt,
        updatedAt: serviceTickets.updatedAt,
      })
      .from(serviceTickets)
      .where(eq(serviceTickets.ticketCode, parsed.data));
  } catch {
    // Kode tidak bisa dipastikan, jadi jangan refund. Memperlakukan galat
    // database sebagai "kode terdaftar" akan membuat kuota tebakan bocor.
    return fail("Layanan pelacakan sedang tidak dapat dihubungi. Coba lagi sebentar.");
  }
  // Miss: kuota global sengaja TIDAK dikembalikan, jadi tebakan salah tetap
  // terakumulasi dan menyapu ruang kode akhirnya tersendat.
  if (!t) return fail("Tiket tidak ditemukan. Periksa lagi kode resinya.");
  // Kode ketemu: kembalikan kuota global, jadi permintaan pelanggan yang
  // benar tidak pernah interfered dengan penyapu kode.
  refundRateLimit(TRACKING_GLOBAL_GUESS_KEY);
  return ok({
    ticket_code: t.ticketCode,
    device_model: t.deviceModel,
    imei_or_sn: t.imeiOrSn
      ? t.imeiOrSn.length > 4
        ? `****${t.imeiOrSn.slice(-4)}`
        : "****"
      : "",
    repair_status: t.repairStatus,
    warranty_days: t.warrantyDays,
    picked_up_at: t.pickedUpAt ? toISO(t.pickedUpAt) : null,
    created_at: toISO(t.createdAt),
    updated_at: toISO(t.updatedAt),
  });
}
