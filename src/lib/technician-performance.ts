/**
 * Agregasi performa per teknisi untuk halaman laporan (D2-A).
 *
 * Durasi diambil dari `completed_at - created_at`: `completed_at` distempel
 * trigger database saat tiket pertama masuk `completed`, jadi angkanya tidak
 * ikut mengembung oleh update sesudahnya seperti `updated_at`. Tiket selesai
 * tanpa `completed_at` (mis. tiket lama sebelum kolom itu ada) tetap dihitung
 * sebagai unit selesai, tetapi tidak ikut rata-rata; waktu selesainya tidak
 * ditebak dari `updated_at`.
 *
 * Fungsi ini murni supaya halaman laporan dan test memakai perhitungan yang
 * sama; jangan menyalin rumusnya ke komponen lain.
 */
import type { ServiceTicket } from "../types/index.ts";

export interface TechnicianPerformance {
  technicianId: string | null;
  /** Tiket berstatus completed atau picked_up untuk teknisi ini. */
  completedCount: number;
  /** Tiket selesai yang punya `completed_at` valid dan ikut rata-rata. */
  durationCount: number;
  /** Rata-rata `completed_at - created_at` dalam milidetik, null bila tidak ada sampel. */
  averageDurationMs: number | null;
}

const MILI_PER_MENIT = 60_000;
const MILI_PER_JAM = 60 * MILI_PER_MENIT;
const MILI_PER_HARI = 24 * MILI_PER_JAM;

function durationSampleMs(ticket: ServiceTicket): number | null {
  if (!ticket.completed_at) return null;
  const selesai = new Date(ticket.completed_at).getTime();
  const mulai = new Date(ticket.created_at).getTime();
  if (Number.isNaN(selesai) || Number.isNaN(mulai)) return null;
  const durasi = selesai - mulai;
  return durasi >= 0 ? durasi : null;
}

/**
 * Kelompokkan tiket selesai per teknisi. Hanya status `completed` dan
 * `picked_up` yang membentuk kelompok; tiket tanpa teknisi masuk kelompok
 * `technicianId: null` supaya hasil kerja yang belum teratribusi tidak hilang
 * dari laporan. Urutan: unit selesai terbanyak, lalu rata-rata tercepat,
 * lalu id teknisi.
 */
export function aggregateTechnicianPerformance(
  tickets: ServiceTicket[]
): TechnicianPerformance[] {
  const groups = new Map<
    string | null,
    { completedCount: number; durationCount: number; totalDurationMs: number }
  >();

  for (const ticket of tickets) {
    if (ticket.repair_status !== "completed" && ticket.repair_status !== "picked_up") {
      continue;
    }
    const technicianId = ticket.technician_id ?? null;
    const group =
      groups.get(technicianId) ??
      { completedCount: 0, durationCount: 0, totalDurationMs: 0 };
    group.completedCount += 1;
    const durasi = durationSampleMs(ticket);
    if (durasi !== null) {
      group.durationCount += 1;
      group.totalDurationMs += durasi;
    }
    groups.set(technicianId, group);
  }

  return [...groups.entries()]
    .map(([technicianId, group]) => ({
      technicianId,
      completedCount: group.completedCount,
      durationCount: group.durationCount,
      averageDurationMs:
        group.durationCount > 0 ? group.totalDurationMs / group.durationCount : null,
    }))
    .sort((a, b) => {
      if (b.completedCount !== a.completedCount) return b.completedCount - a.completedCount;
      const rataA = a.averageDurationMs ?? Number.POSITIVE_INFINITY;
      const rataB = b.averageDurationMs ?? Number.POSITIVE_INFINITY;
      if (rataA !== rataB) return rataA - rataB;
      return (a.technicianId ?? "").localeCompare(b.technicianId ?? "");
    });
}

/** Durasi rata-rata yang siap tampil: menit di bawah 1 jam, jam di bawah 2 hari, lalu hari. */
export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "-";
  if (ms < MILI_PER_JAM) return `${Math.round(ms / MILI_PER_MENIT)} mnt`;
  if (ms < 2 * MILI_PER_HARI) {
    return `${(ms / MILI_PER_JAM).toFixed(1).replace(".", ",")} jam`;
  }
  return `${(ms / MILI_PER_HARI).toFixed(1).replace(".", ",")} hari`;
}
