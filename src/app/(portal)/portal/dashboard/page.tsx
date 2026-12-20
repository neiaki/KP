"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useStore } from "@/context/store-context";
import { formatIDR, formatDate } from "@/lib/utils";
import {
  TrendingUp,
  CreditCard,
  Wrench,
  AlertTriangle,
  Boxes,
  CheckCircle,
  PlusCircle,
  ArrowRight,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RoleBadge } from "@/components/portal/role-badge";
import { ButtonLink } from "@/components/button-link";
import type { RepairStatus } from "@/types";

export default function AdminDashboardPage() {
  const {
    products,
    inventoryUnits,
    transactions,
    serviceTickets,
    currentRole,
    snapshotTruncated,
    mounted,
    isHydrating,
  } = useStore();
  const [stockThreshold, setStockThreshold] = useState<number>(2);

  // Metrik dan daftar transaksi staf tidak boleh menghitung transaksi demo.
  // Transaksi demo hanya untuk riwayat akun pelanggan contoh, bukan omzet toko.
  const realTransactions = transactions.filter((tx) => !tx.is_demo);

  // Financial metrics
  const totalRevenue = realTransactions.reduce((acc, curr) => acc + (curr.final_payment ?? curr.final_paid_amount ?? 0), 0);
  const totalTradeInDeductions = realTransactions.reduce((acc, curr) => acc + (curr.trade_in_deduction ?? 0), 0);
  const totalTransactionsCount = realTransactions.length;

  // Active tickets (not completed or picked up)
  const activeTickets = serviceTickets.filter(
    (t) => t.repair_status !== "completed" && t.repair_status !== "picked_up" && t.repair_status !== "cancelled"
  );
  const completedTickets = serviceTickets.filter(
    (t) => t.repair_status === "completed" || t.repair_status === "picked_up"
  );

  // Low Stock Warnings Calculation per Product Model
  //
  // Satu lintasan inventaris membangun Map product_id -> jumlah unit available
  // (O(unit)), lalu setiap produk hanya membaca Map itu. Versi lama memfilter
  // seluruh daftar unit untuk setiap produk, jadi O(produk x unit) pada setiap
  // render.
  const productStockMap = React.useMemo(() => {
    const availableByProduct = new Map<number, number>();
    for (const unit of inventoryUnits) {
      if (unit.product_id === null || unit.is_demo || unit.status !== "available") continue;
      availableByProduct.set(
        unit.product_id,
        (availableByProduct.get(unit.product_id) ?? 0) + 1
      );
    }
    return products.map((prod) => {
      const availableCount = availableByProduct.get(prod.id) ?? 0;
      return {
        product: prod,
        availableCount,
        isLowStock: availableCount <= stockThreshold,
      };
    });
  }, [products, inventoryUnits, stockThreshold]);

  const lowStockItems = productStockMap.filter((item) => item.isLowStock);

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

  // mounted dan isHydrating keduanya digerbang: sebelum snapshot pertama
  // (live) atau hidrasi localStorage (demo) selesai, angka di bawah masih
  // nol dan daftar masih kosong bawaan, jadi skeleton menggantikannya.
  // Navigasi antarhalaman portal tidak memicunya lagi karena keduanya
  // sudah selesai sejak muat pertama.
  if (!mounted || isHydrating) {
    return (
      <div className="space-y-6 pb-12 sm:space-y-8" aria-busy="true">
        <p role="status" className="sr-only">
          Memuat ringkasan dashboard
        </p>
        <div
          aria-hidden="true"
          className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-2">
            <div className="h-8 w-56 max-w-full animate-pulse rounded-lg bg-line" />
            <div className="h-4 w-80 max-w-full animate-pulse rounded bg-line" />
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="h-11 w-full animate-pulse rounded-lg bg-line sm:h-9 sm:w-44" />
            <div className="h-11 w-full animate-pulse rounded-lg bg-line sm:h-9 sm:w-40" />
          </div>
        </div>
        <div aria-hidden="true" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="border-line shadow-sm">
              <CardContent className="space-y-3 p-4 pt-4 sm:p-5 sm:pt-5">
                <div className="h-3.5 w-24 max-w-full animate-pulse rounded bg-paper" />
                <div className="h-7 w-32 max-w-full animate-pulse rounded bg-paper" />
                <div className="h-3.5 w-40 max-w-full animate-pulse rounded bg-paper" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div aria-hidden="true" className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
          {[0, 1].map((i) => (
            <Card key={i} className="border-line shadow-sm lg:col-span-6">
              <CardContent className="space-y-3 p-4 pt-4 sm:p-6 sm:pt-6">
                <div className="h-5 w-48 max-w-full animate-pulse rounded bg-paper" />
                <div className="h-3.5 w-64 max-w-full animate-pulse rounded bg-paper" />
                <div className="h-11 w-full animate-pulse rounded-lg bg-paper" />
                <div className="h-11 w-full animate-pulse rounded-lg bg-paper" />
                <div className="h-11 w-full animate-pulse rounded-lg bg-paper" />
              </CardContent>
            </Card>
          ))}
        </div>
        <Card aria-hidden="true" className="border-line shadow-sm">
          <CardContent className="space-y-3 p-4 pt-4 sm:p-6 sm:pt-6">
            <div className="h-5 w-56 max-w-full animate-pulse rounded bg-paper" />
            <div className="h-3.5 w-72 max-w-full animate-pulse rounded bg-paper" />
            <div className="h-11 w-full animate-pulse rounded-lg bg-paper" />
            <div className="h-11 w-full animate-pulse rounded-lg bg-paper" />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12 sm:space-y-8">
      {/* Header dashboard */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-black tracking-[-0.01em] text-ink sm:tracking-tight sm:text-3xl">
              Dashboard Admin &amp; Owner
            </h1>
            <RoleBadge role={currentRole} />
          </div>
          <p className="mt-1.5 max-w-xl text-sm leading-6 text-muted">
            Ringkasan performa penjualan, mutasi stok IMEI, dan pemantauan Meja Servis toko At Cell.
          </p>
        </div>

        {/* Stack di HP: dua CTA yang sharing lebar 375px menyisakan teks
            "Tambah Master Produk" yang membungkus dua baris. Di bawah sm
            tumpukan CTA ini disembunyikan supaya metrik terlihat di layar
            pertama (aksi yang sama tetap ada di sidebar); salam dan
            deskripsi di atasnya tetap tampil. */}
        <div className="hidden flex-col gap-2 sm:flex sm:flex-row sm:items-center">
          <ButtonLink
            href="/portal/products"
            size="sm"
            className="h-11 w-full gap-2 text-sm font-semibold sm:h-9 sm:w-auto sm:text-xs"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Tambah Master Produk</span>
          </ButtonLink>
          <ButtonLink
            href="/portal/pos"
            variant="outline"
            size="sm"
            className="h-11 w-full gap-2 text-sm font-semibold sm:h-9 sm:w-auto sm:text-xs"
          >
            <CreditCard className="w-4 h-4" />
            <span>Buka POS Kasir</span>
          </ButtonLink>
        </div>
      </div>

      {/* Kartu ringkasan */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <Card className="border-line shadow-sm transition-[border-color,box-shadow] hover:border-accent/50 hover:shadow">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 p-4 pb-2 sm:p-5 sm:pb-2">
            <CardTitle className="text-[13px] font-semibold leading-snug text-muted">
              Total Omzet Penjualan
            </CardTitle>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-deep">
              <TrendingUp className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
            <div className="text-[22px] font-black leading-8 tracking-tight text-ink break-all tabular-nums sm:text-2xl">
              {formatIDR(totalRevenue)}
            </div>
            <div className="mt-1.5 text-xs leading-5 text-muted">
              {/* Format uang selalu lewat formatIDR. Versi lama memakai
                  toLocaleString("id-ID") yang mencetak "Rp1.500.000" tanpa
                  pemisah ribuan gaya Indonesia, jadi angkanya beda dari
                  setiap harga lain di portal ini. */}
              Termasuk potongan trade-in{" "}
              <span className="font-semibold text-ink">
                {formatIDR(totalTradeInDeductions)}
              </span>
            </div>
            {snapshotTruncated && (
              <div className="mt-1.5 text-xs leading-5 text-muted">
                Dari 500 transaksi terakhir yang dimuat
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-line shadow-sm transition-[border-color,box-shadow] hover:border-accent/50 hover:shadow">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 p-4 pb-2 sm:p-5 sm:pb-2">
            <CardTitle className="text-[13px] font-semibold leading-snug text-muted">
              Jumlah Transaksi POS
            </CardTitle>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-paper text-muted ring-1 ring-inset ring-line">
              <CreditCard className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
            <div className="text-[22px] font-black leading-8 tracking-tight text-ink break-all tabular-nums sm:text-2xl">
              {totalTransactionsCount} Transaksi
            </div>
            <p className="mt-1.5 text-xs leading-5 text-muted">
              Faktur terbit dengan garansi IMEI resmi toko
            </p>
          </CardContent>
        </Card>

        <Card className="border-line shadow-sm transition-[border-color,box-shadow] hover:border-accent/50 hover:shadow">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 p-4 pb-2 sm:p-5 sm:pb-2">
            <CardTitle className="text-[13px] font-semibold leading-snug text-muted">
              Tiket Servis Aktif
            </CardTitle>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn-bg text-warn">
              <Wrench className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
            <div className="text-[22px] font-black leading-8 tracking-tight text-warn break-all tabular-nums sm:text-2xl">
              {activeTickets.length} Unit
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs leading-5 text-muted">
              <span className="font-semibold text-good">{completedTickets.length} selesai</span>
              <Link
                href="/portal/service"
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent-deep hover:underline sm:min-h-9"
              >
                Buka meja servis <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card className="border-line shadow-sm transition-[border-color,box-shadow] hover:border-accent/50 hover:shadow">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 p-4 pb-2 sm:p-5 sm:pb-2">
            <CardTitle className="text-[13px] font-semibold leading-snug text-muted">
              Peringatan Stok Rendah
            </CardTitle>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bad-bg text-bad">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
            <div className="text-[22px] font-black leading-8 tracking-tight text-bad break-all tabular-nums sm:text-2xl">
              {lowStockItems.length} Model
            </div>
            <p className="mt-1.5 text-xs leading-5 text-muted">
              Stok di bawah {stockThreshold} unit fisik yang berstatus tersedia
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Dua panel: daftar model stok menipis dan antrian tiket servis aktif */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
        <div className="space-y-4 lg:col-span-6">
          <Card className="border-line shadow-sm">
            <CardHeader className="flex flex-col items-start gap-3 border-b border-line p-4 pb-3 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pb-4">
              <div>
                <CardTitle className="flex items-center gap-2.5 text-base font-bold">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bad-bg text-bad">
                    <AlertTriangle className="h-4 w-4" />
                  </span>
                  <span>Daftar Model Stok Menipis</span>
                </CardTitle>
                <CardDescription className="text-[13px] leading-5">
                  Model dengan unit siap jual berada di bawah batas ambang
                </CardDescription>
              </div>

              <div className="flex w-full items-center gap-2 sm:w-auto">
                <label htmlFor="stock-threshold" className="text-[13px] font-medium text-muted">
                  Batas:
                </label>
                <select
                  id="stock-threshold"
                  value={stockThreshold}
                  onChange={(e) => setStockThreshold(Number(e.target.value))}
                  className="h-11 flex-1 rounded-lg border border-line bg-paper px-3 text-base font-semibold text-ink transition-colors hover:border-accent sm:h-9 sm:flex-none sm:text-xs"
                >
                  <option value={1}>1 unit</option>
                  <option value={2}>2 unit</option>
                  <option value={3}>3 unit</option>
                  <option value={5}>5 unit</option>
                </select>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {lowStockItems.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-good-bg text-good">
                    <CheckCircle className="h-5 w-5" />
                  </div>
                  <p className="mx-auto max-w-sm text-sm leading-6 text-muted">
                    Semua model handphone memiliki stok aman di atas ambang batas.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {lowStockItems.map((item) => (
                    <li
                      key={item.product.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 transition-colors hover:bg-paper sm:px-6"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-paper text-xs font-bold text-muted ring-1 ring-inset ring-line">
                          {item.product.brand[0]}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-ink">
                            {item.product.brand} {item.product.model_name}
                          </div>
                          <div className="text-xs text-muted">
                            Harga acuan: {formatIDR(item.product.default_price)}
                          </div>
                        </div>
                      </div>

                      <div className="flex w-full items-center gap-2 pl-[3.25rem] sm:w-auto sm:pl-0">
                        <Badge
                          variant={item.availableCount === 0 ? "destructive" : "warning"}
                          className="font-mono text-xs font-bold"
                        >
                          Sisa {item.availableCount} unit
                        </Badge>
                        <ButtonLink
                          href="/portal/inventory"
                          size="sm"
                          variant="outline"
                          className="ml-auto h-11 text-xs sm:h-9"
                        >
                          Tambah IMEI
                        </ButtonLink>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 lg:col-span-6">
          <Card className="border-line shadow-sm">
            <CardHeader className="flex flex-col items-start gap-3 border-b border-line p-4 pb-3 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pb-4">
              <div>
                <CardTitle className="flex items-center gap-2.5 text-base font-bold">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn-bg text-warn">
                    <Wrench className="h-4 w-4" />
                  </span>
                  <span>Antrian Tiket Servis Aktif</span>
                </CardTitle>
                <CardDescription className="text-[13px] leading-5">
                  Unit dalam tahapan diagnosa, persetujuan, atau pengerjaan
                </CardDescription>
              </div>
              <ButtonLink
                href="/portal/service"
                variant="ghost"
                size="sm"
                className="-ml-2 min-h-11 gap-1 text-sm text-accent-deep sm:min-h-0 sm:text-xs"
              >
                Lihat semua <ArrowRight className="h-3.5 w-3.5" />
              </ButtonLink>
            </CardHeader>
            <CardContent className="p-0">
              {activeTickets.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-good-bg text-good">
                    <CheckCircle className="h-5 w-5" />
                  </div>
                  <p className="mx-auto max-w-sm text-sm leading-6 text-muted">
                    Tidak ada unit servis yang sedang tertunda atau dikerjakan saat ini.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {activeTickets.slice(0, 5).map((ticket) => (
                    <li
                      key={ticket.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-4 transition-colors hover:bg-paper sm:px-6"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="break-all font-mono text-xs font-bold text-accent-deep">
                            {ticket.ticket_code}
                          </span>
                          <span className="text-sm font-semibold text-ink">
                            {ticket.device_model}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted">
                          {ticket.customer_name} &middot; {ticket.issue_notes.slice(0, 35)}...
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant="warning" className="text-[11px] font-bold">
                          {REPAIR_STATUS_LABEL[ticket.repair_status]}
                        </Badge>
                        <ButtonLink
                          href="/portal/service"
                          size="sm"
                          variant="ghost"
                          className="h-11 w-11 p-0 sm:h-9 sm:w-9"
                          aria-label={`Buka meja servis ${ticket.ticket_code}`}
                        >
                          <ArrowRight className="h-4 w-4" />
                        </ButtonLink>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Transaksi kasir terbaru. Dua tampilan dari sumber data yang sama
          (transactions): kartu bertumpuk di layar sempit, tabel di layar
          lebar. Tabel 7 kolom ini sekitar 810px, jadi di 375px hampir
          seluruhnya tersembunyi di balik overflow-x-auto. Breakpoint di xl, bukan md
          atau lg, karena di 768px tablet tabelnya masih 87px lebih lebar
          dari wadahnya dan kolom waktu terpotong. */}
      <Card className="border-line shadow-sm">
        <CardHeader className="flex flex-col items-start gap-3 border-b border-line p-4 pb-3 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pb-4">
          <div>
            <CardTitle className="flex items-center gap-2.5 text-base font-bold">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-deep">
                <Boxes className="h-4 w-4" />
              </span>
              <span>Daftar Transaksi Kasir Terbaru</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Histori invoice penjualan smartphone fisik dan pemotongan tukar tambah
            </CardDescription>
          </div>
          <ButtonLink
            href="/portal/pos"
            size="sm"
            className="-ml-2 min-h-11 text-sm sm:min-h-0 sm:text-xs"
          >
            Transaksi baru
          </ButtonLink>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-line xl:hidden">
            {realTransactions.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm leading-6 text-muted">
                Belum ada transaksi kasir tercatat.
              </p>
            ) : (
              realTransactions.slice(0, 8).map((tx) => (
                <div key={tx.id} className="space-y-2 p-4 sm:px-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    {/* Kolom ini berjudul ID Faktur, jadi isinya harus nomor
                        faktur yang dipakai pelanggan di kasir, bukan id baris.
                        Id baris cuma angka urut internal (1, 2, 3) yang tidak
                        bisa dipakai melacak pembelian. Nomor faktur dibuat
                        trigger trg_invoice_number; transaksi lama dari mode
                        lokal belum punya nomor sehingga jatuh ke id. */}
                    <span className="break-all font-mono text-sm font-bold text-accent-deep">
                      {tx.invoice_number ?? `#${tx.id}`}
                    </span>
                    <span className="text-lg font-black tabular-nums text-good">
                      {formatIDR(tx.final_payment ?? tx.final_paid_amount ?? 0)}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <div>
                      <dt className="text-muted">Pelanggan</dt>
                      <dd className="break-words font-medium text-ink">
                        {tx.customer_name || "Tamu walk-in"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Metode bayar</dt>
                      <dd className="font-mono font-bold text-ink">{tx.payment_method}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Waktu transaksi</dt>
                      <dd className="text-ink">{formatDate(tx.created_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Tukar tambah</dt>
                      <dd className="text-ink">
                        {tx.trade_in
                          ? `${tx.trade_in.original_brand_model} (${formatIDR(
                              tx.trade_in_deduction ?? 0
                            )})`
                          : "-"}
                      </dd>
                    </div>
                  </dl>

                  {tx.items?.map((item) => (
                    <p key={item.id} className="text-xs text-muted">
                      Unit #{item.unit_id}
                      {item.unit?.imei && (
                        <span className="ml-1 font-mono text-accent-deep">
                          IMEI {item.unit.imei}
                        </span>
                      )}
                    </p>
                  ))}
                </div>
              ))
            )}
          </div>

          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-paper text-[11px] font-semibold text-muted">
                <tr>
                  <th className="p-3">ID Faktur</th>
                  <th className="p-3">Pelanggan</th>
                  <th className="p-3">Unit Handphone</th>
                  <th className="p-3">Tukar Tambah</th>
                  <th className="p-3">Metode Bayar</th>
                  <th className="p-3">Total Bayar</th>
                  <th className="p-3">Waktu Transaksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {realTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center leading-6 text-muted">
                      Belum ada transaksi kasir tercatat.
                    </td>
                  </tr>
                ) : (
                  realTransactions.slice(0, 8).map((tx) => (
                    <tr key={tx.id} className="transition-colors hover:bg-paper/80">
                      <td className="whitespace-nowrap p-3 font-mono font-bold text-accent-deep">
                        {tx.invoice_number ?? `#${tx.id}`}
                      </td>
                      <td className="p-3 font-medium text-ink">
                        {tx.customer_name || "Tamu walk-in"}
                        {tx.customer_phone && (
                          <div className="font-mono text-[11px] text-muted">
                            {tx.customer_phone}
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        {tx.items?.map((item) => (
                          <div key={item.id}>
                            <span className="font-semibold text-ink">
                              Unit #{item.unit_id}
                            </span>
                            {item.unit?.imei && (
                              <span className="block font-mono text-[11px] text-muted">
                                IMEI: {item.unit.imei}
                              </span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td className="p-3">
                        {tx.trade_in ? (
                          <div>
                            <Badge variant="info" className="text-[11px]">
                              -{formatIDR(tx.trade_in_deduction ?? 0)}
                            </Badge>
                            <div className="mt-0.5 text-[11px] text-muted">
                              {tx.trade_in.original_brand_model}
                            </div>
                          </div>
                        ) : (
                          <span className="text-muted">-</span>
                        )}
                      </td>
                      <td className="p-3 font-mono font-bold text-muted">
                        {tx.payment_method}
                      </td>
                      <td className="p-3 text-sm font-black tabular-nums text-good">
                        {formatIDR(tx.final_payment ?? tx.final_paid_amount ?? 0)}
                      </td>
                      <td className="whitespace-nowrap p-3 text-muted">
                        {formatDate(tx.created_at)}
                      </td>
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
