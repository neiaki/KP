import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  aggregateTechnicianPerformance,
  formatDurationMs,
} from "../src/lib/technician-performance.ts";
import type { ServiceTicket } from "../src/types/index.ts";

function tiket(
  id: number,
  technicianId: string | null,
  repairStatus: ServiceTicket["repair_status"],
  createdAt: string,
  completedAt?: string | null
): ServiceTicket {
  return {
    id,
    ticket_code: `SRV-20260101-TEST${String(id).padStart(4, "0")}`,
    customer_name: "Pelanggan",
    customer_phone: "",
    technician_id: technicianId,
    device_model: "Unit",
    imei_or_sn: "",
    issue_notes: "",
    repair_status: repairStatus,
    sparepart_fee: 0,
    labor_fee: 0,
    total_fee: 0,
    photo_urls: [],
    created_at: createdAt,
    updated_at: createdAt,
    completed_at: completedAt ?? null,
  };
}

const JAM = 60 * 60 * 1000;

test("menghitung unit selesai dan rata-rata durasi per teknisi", () => {
  const hasil = aggregateTechnicianPerformance([
    tiket(1, "tech-a", "completed", "2026-01-01T00:00:00.000Z", "2026-01-01T02:00:00.000Z"),
    // picked_up tetap selesai, dan durasinya tetap dari completed_at,
    // bukan dari updated_at yang berisi waktu serah terima.
    tiket(2, "tech-a", "picked_up", "2026-01-02T00:00:00.000Z", "2026-01-02T04:00:00.000Z"),
    tiket(3, "tech-b", "completed", "2026-01-01T00:00:00.000Z", "2026-01-01T01:00:00.000Z"),
    tiket(4, "tech-a", "in_progress", "2026-01-03T00:00:00.000Z"),
    tiket(5, "tech-b", "cancelled", "2026-01-03T00:00:00.000Z"),
  ]);

  assert.deepEqual(hasil, [
    {
      technicianId: "tech-a",
      completedCount: 2,
      durationCount: 2,
      averageDurationMs: 3 * JAM,
    },
    {
      technicianId: "tech-b",
      completedCount: 1,
      durationCount: 1,
      averageDurationMs: 1 * JAM,
    },
  ]);
});

test("tiket selesai tanpa completed_at tetap dihitung, tetapi tidak ikut rata-rata", () => {
  const hasil = aggregateTechnicianPerformance([
    // Tiket lama sebelum kolom completed_at ada: selesai, cap waktunya null.
    tiket(1, "tech-a", "completed", "2026-01-01T00:00:00.000Z", null),
    tiket(2, "tech-a", "completed", "2026-01-01T00:00:00.000Z", "2026-01-01T05:00:00.000Z"),
    // Cap waktu rusak atau sebelum tiket dibuat tidak boleh mengarang durasi.
    tiket(3, "tech-a", "picked_up", "2026-01-02T00:00:00.000Z", "bukan-tanggal"),
    tiket(4, "tech-a", "completed", "2026-01-03T05:00:00.000Z", "2026-01-03T01:00:00.000Z"),
    tiket(5, null, "completed", "2026-01-04T00:00:00.000Z", null),
  ]);

  assert.deepEqual(hasil, [
    {
      technicianId: "tech-a",
      completedCount: 4,
      durationCount: 1,
      averageDurationMs: 5 * JAM,
    },
    {
      technicianId: null,
      completedCount: 1,
      durationCount: 0,
      averageDurationMs: null,
    },
  ]);
});

test("tidak ada tiket selesai berarti tidak ada baris performa", () => {
  assert.deepEqual(aggregateTechnicianPerformance([]), []);
  assert.deepEqual(
    aggregateTechnicianPerformance([
      tiket(1, "tech-a", "testing", "2026-01-01T00:00:00.000Z"),
      tiket(2, "tech-a", "cancelled", "2026-01-01T00:00:00.000Z"),
    ]),
    []
  );
});

test("halaman laporan memakai agregasi per teknisi dari completed_at", () => {
  const halaman = readFileSync(
    new URL("../src/app/(portal)/portal/reports/page.tsx", import.meta.url),
    "utf8"
  );
  assert.match(halaman, /aggregateTechnicianPerformance\(serviceTickets\)/);
  assert.match(halaman, /formatDurationMs\(row\.averageDurationMs\)/);
  assert.match(halaman, /Produktivitas per Teknisi/);
});

test("formatDurationMs menampilkan satuan yang terbaca dan menolak nilai rusak", () => {
  assert.equal(formatDurationMs(null), "-");
  assert.equal(formatDurationMs(undefined), "-");
  assert.equal(formatDurationMs(Number.NaN), "-");
  assert.equal(formatDurationMs(-1), "-");
  assert.equal(formatDurationMs(30 * 60 * 1000), "30 mnt");
  assert.equal(formatDurationMs(90 * 60 * 1000), "1,5 jam");
  assert.equal(formatDurationMs(36 * JAM), "36,0 jam");
  assert.equal(formatDurationMs(72 * JAM), "3,0 hari");
});
