"use client";

import React from "react";
import { useStore } from "@/context/store-context";
import { formatIDR, formatDate } from "@/lib/utils";
import {
  UserCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RoleBadge } from "@/components/portal/role-badge";
import {
  aggregateTechnicianPerformance,
  formatDurationMs,
} from "@/lib/technician-performance";
import type { RepairStatus } from "@/types";

export default function TechnicianReportsPage() {
  const { serviceTickets, profiles, currentRole, snapshotTruncated } = useStore();

  const completedTickets = serviceTickets.filter(
    (t) => t.repair_status === "completed" || t.repair_status === "picked_up"
  );
  const activeTickets = serviceTickets.filter(
    (t) => t.repair_status !== "completed" && t.repair_status !== "picked_up" && t.repair_status !== "cancelled"
  );


  /* Tiket batal dihitung sebagai tiket yang tidak selesai, jadi angka ini
     jujur soal hasil kerja meja servis, bukan cuma Technician happy path. */
  const totalTickets = serviceTickets.length;
  const successRate =
    totalTickets === 0
      ? 0
      : Math.round((completedTickets.length / totalTickets) * 100);
  // Omzet servis hanya tiket selesai/diambil: tiket berjalan dan batal
  // belum menjadi pendapatan, jadi tidak ikut dijumlah sebagai omzet.
  const totalSparepartRevenue = completedTickets.reduce((acc, t) => acc + t.sparepart_fee, 0);
  const totalLaborRevenue = completedTickets.reduce((acc, t) => acc + t.labor_fee, 0);
  const totalServiceOmzet = totalSparepartRevenue + totalLaborRevenue;

  // Performa per teknisi (D2-A): unit selesai dan rata-rata waktu dari tiket
  // masuk sampai masuk completed, dihitung dari completed_at. Nama teknisi
  // diambil dari profil yang sudah dimuat snapshot; id tanpa profil tetap
  // ditampilkan sebagai teknisi tidak dikenal, bukan dibuang diam-diam.
  const technicianPerformance = aggregateTechnicianPerformance(serviceTickets);

  // Label status tiket yang sama dengan peta di halaman servis, supaya
  // badge di sini tidak lagi menampilkan enum mentah berbahasa Inggris.
  const REPAIR_STATUS_LABEL: Record<RepairStatus, string> = {
    received: "Diterima",
    diagnosing: "Pengecekan komponen",
    waiting_approval: "Menunggu persetujuan biaya",
    in_progress: "Sedang dikerjakan",
    testing: "Uji fungsi QC",
    completed: "Selesai reparasi",
    picked_up: "Sudah diambil pelanggan",
    cancelled: "Dibatalkan",
  };

  return (
    <div className="space-y-6 pb-12 sm:space-y-8">
      {/* Header laporan */}
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-black tracking-[-0.01em] text-ink sm:tracking-tight sm:text-3xl">
            Laporan Produktivitas &amp; Meja Servis
          </h1>
          <RoleBadge role={currentRole} />
        </div>
        <p className="mt-1 text-sm text-muted">
          Analisis kecepatan penyelesaian reparasi, pendapatan jasa, dan performa teknisi.
        </p>
      </div>

      {/* Statistik ringkas sebaris: label + nilai dengan pembatas, bukan
          empat kartu KPI. Tabel di bawah sudah membawa detail per tiket,
          jadi di sini cukup angka ringkasannya. Nilai tetap netral ink;
          angka dan label sama persis dengan kartu sebelumnya. */}
      <div className="flex flex-wrap items-start gap-x-5 gap-y-3 rounded-xl border border-line bg-card px-4 py-3.5 shadow-sm sm:px-5">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-bold text-muted">Total Unit Selesai Diperbaiki</span>
            <span className="text-base font-black tabular-nums text-ink">
              {completedTickets.length} Unit
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            {/* Dihitung dari data, bukan ditulis tangan. Versi lama
                menampilkan "Tingkat keberhasilan 100%" di bawah angka yang
                bisa saja 0, jadi halaman ini pernah mengklaim 100% padahal
                tidak ada tiket yang pernah selesai. */}
            {totalTickets === 0
              ? "Belum ada tiket servis yang tercatat"
              : `${successRate}% tiket selesai dari ${totalTickets} tiket masuk`}
          </p>
        </div>

        <span aria-hidden="true" className="hidden h-8 w-px self-center bg-line sm:block" />

        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-bold text-muted">Unit Sedang Pengerjaan</span>
            <span className="text-base font-black tabular-nums text-ink">
              {activeTickets.length} Unit
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">Antrian di meja reparasi</p>
        </div>

        <span aria-hidden="true" className="hidden h-8 w-px self-center bg-line sm:block" />

        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-bold text-muted">Omzet Jasa Teknisi (Labor)</span>
            <span className="text-base font-black tabular-nums text-ink">
              {formatIDR(totalLaborRevenue)}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">Kontribusi laba bersih jasa</p>
        </div>

        <span aria-hidden="true" className="hidden h-8 w-px self-center bg-line sm:block" />

        <div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs font-bold text-muted">Total Omzet Meja Servis</span>
            <span className="text-base font-black tabular-nums text-ink">
              {formatIDR(totalServiceOmzet)}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-muted">
            Suku cadang + biaya pengerjaan dari tiket selesai
            {snapshotTruncated ? ", 500 tiket terakhir yang dimuat" : ""}
          </p>
        </div>
      </div>

      {/* Performa per teknisi. Rata-rata durasi hanya memakai tiket yang
          punya completed_at, jadi tiket lama tanpa cap waktu selesai tetap
          terhitung selesai tanpa mengarang angka durasinya. */}
      <Card className="border-line shadow-sm">
        <CardHeader className="border-b border-line p-4 pb-3 sm:p-6 sm:pb-3">
          <CardTitle className="text-base font-bold">
            Produktivitas per Teknisi
          </CardTitle>
          <CardDescription className="text-xs">
            Unit selesai dan rata-rata waktu pengerjaan dari tiket masuk
            sampai selesai dikerjakan
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {technicianPerformance.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted">
              Belum ada unit selesai yang tercatat.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-paper font-semibold text-muted">
                  <tr>
                    <th className="p-3">Teknisi</th>
                    <th className="p-3">Unit Selesai</th>
                    <th className="p-3">Rata-rata Durasi Pengerjaan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {technicianPerformance.map((row) => (
                    <tr key={row.technicianId ?? "tanpa-teknisi"} className="hover:bg-paper/80">
                      <td className="p-3 font-semibold text-ink">
                        {row.technicianId === null
                          ? "Tanpa teknisi"
                          : (profiles.find((p) => p.id === row.technicianId)?.full_name ??
                            "Teknisi tidak dikenal")}
                      </td>
                      <td className="p-3 text-muted">{row.completedCount} Unit</td>
                      <td className="p-3 text-muted">
                        {formatDurationMs(row.averageDurationMs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Rincian tiket tim teknisi. Kartu bertumpuk di layar sempit, tabel
          di layar lebar, keduanya dari serviceTickets yang sama. Tabel 8
          kolom ini lebarnya sekitar 900px, jadi di 375px kolom biaya sama
          sekali tidak terlihat. Breakpoint di xl, bukan md atau lg, karena di
          1024px sidebar memakan 256px dan tabel masih 183px lebih lebar dari wadahnya. */}
      <Card className="border-line shadow-sm">
        <CardHeader className="border-b border-line p-4 pb-3 sm:p-6 sm:pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-bold">
            <UserCheck className="h-5 w-5 text-accent-deep" />
            <span>Rincian Tiket Pengerjaan Tim Teknisi</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Daftar penanganan reparasi tiket masuk oleh teknisi aktif
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-line xl:hidden">
            {serviceTickets.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted">
                Belum ada tiket servis yang tercatat.
              </p>
            ) : (
              serviceTickets.map((t) => (
                <div key={t.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="whitespace-nowrap font-mono text-xs font-bold text-accent-deep">
                        {t.ticket_code}
                      </p>
                      <p className="text-sm font-bold text-ink">{t.device_model}</p>
                      <p className="text-[11px] text-muted">{t.customer_name}</p>
                    </div>
                    <Badge
                      variant={
                        t.repair_status === "completed" || t.repair_status === "picked_up"
                          ? "success"
                          : "warning"
                      }
                      className="shrink-0 text-[11px] font-bold"
                    >
                      {REPAIR_STATUS_LABEL[t.repair_status]}
                    </Badge>
                  </div>

                  <p className="rounded-lg bg-paper p-2.5 text-xs text-muted">
                    {t.issue_notes}
                  </p>

                  <dl className="grid grid-cols-3 gap-x-2 gap-y-1 text-xs">
                    <div>
                      <dt className="text-muted">Sparepart</dt>
                      <dd className="text-ink">{formatIDR(t.sparepart_fee)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Jasa</dt>
                      <dd className="font-semibold text-ink">{formatIDR(t.labor_fee)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Total</dt>
                      <dd className="font-black text-accent-deep">{formatIDR(t.total_fee)}</dd>
                    </div>
                  </dl>

                  <p className="text-[11px] text-muted">
                    Terakhir update: {formatDate(t.updated_at)}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-paper font-semibold text-muted">
                <tr>
                  <th className="p-3">Kode Tiket</th>
                  <th className="p-3">Model Unit &amp; Pemilik</th>
                  <th className="p-3">Keluhan Kerusakan</th>
                  <th className="p-3">Status Saat Ini</th>
                  <th className="p-3">Biaya Sparepart</th>
                  <th className="p-3">Biaya Jasa</th>
                  <th className="p-3">Total Biaya</th>
                  <th className="p-3">Terakhir Update</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {serviceTickets.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-muted">
                      Belum ada tiket servis yang tercatat.
                    </td>
                  </tr>
                ) : (
                  serviceTickets.map((t) => (
                    <tr key={t.id} className="hover:bg-paper/80">
                      <td className="whitespace-nowrap p-3 font-mono font-bold text-accent-deep">
                        {t.ticket_code}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-ink">{t.device_model}</div>
                        <div className="text-[11px] text-muted">{t.customer_name}</div>
                      </td>
                      <td className="max-w-xs truncate p-3 text-muted">{t.issue_notes}</td>
                      <td className="p-3">
                        <Badge
                          variant={
                            t.repair_status === "completed" || t.repair_status === "picked_up"
                              ? "success"
                              : "warning"
                          }
                          className="text-[11px] font-bold"
                        >
                          {REPAIR_STATUS_LABEL[t.repair_status]}
                        </Badge>
                      </td>
                      <td className="p-3 text-muted">{formatIDR(t.sparepart_fee)}</td>
                      <td className="p-3 font-semibold text-ink">{formatIDR(t.labor_fee)}</td>
                      <td className="p-3 font-black text-accent-deep">{formatIDR(t.total_fee)}</td>
                      <td className="p-3 text-muted">{formatDate(t.updated_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
