"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useStore } from "@/context/store-context";
import { Locale } from "@/lib/translations";
import { formatIDR, formatDate, formatDateOnly } from "@/lib/utils";
import { serviceWarrantyEnd } from "@/lib/warranty";
import { trackTicketPublic } from "@/lib/actions/service";
import { TICKET_CODE_EXAMPLE } from "@/lib/ticket-code";
import { RepairStatus, ServiceTicket } from "@/types";
import {
  Search,
  Check,
  AlertCircle,
  Printer,
  ShieldCheck,
  Smartphone,
  Copy,
  FileText,
  Camera,
  X,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/button-link";
import { cleanWaNumber } from "@/lib/wa";

const WORKFLOW_STEPS: { key: RepairStatus; verbId: string; verbEn: string; descId: string; descEn: string }[] = [
  { key: "received", verbId: "HP diterima di konter", verbEn: "Received at the counter", descId: "HP sudah kami terima dan dapat antrean teknisi.", descEn: "Your phone is checked in and queued." },
  { key: "diagnosing", verbId: "Dicek kerusakannya", verbEn: "Being diagnosed", descId: "Teknisi tes komponen untuk tahu rusaknya apa.", descEn: "Technician tests parts to find the fault." },
  { key: "waiting_approval", verbId: "Tunggu persetujuan biaya", verbEn: "Waiting for your approval", descId: "Rincian sparepart dan jasa diinfokan dulu.", descEn: "Sparepart and labor quoted before any work." },
  { key: "in_progress", verbId: "Dikerjakan", verbEn: "Being repaired", descId: "Ganti komponen dan perbaiki hardware atau software.", descEn: "Parts replaced, hardware or software fixed." },
  { key: "testing", verbId: "Dites semua fungsi", verbEn: "Testing every function", descId: "Layar, kamera, sinyal dan charging dicek.", descEn: "Screen, camera, signal and charging checked." },
  { key: "completed", verbId: "Beres, tinggal diambil", verbEn: "Done, ready for pickup", descId: "Datang ke toko dengan membawa nota.", descEn: "Come to the shop with your receipt." },
  { key: "picked_up", verbId: "Sudah diambil", verbEn: "Picked up", descId: "HP diserahkan kembali plus kartu garansi servis.", descEn: "Phone handed back with service warranty card." },
];

export function Lightbox({
  photos,
  index,
  locale,
  ticketCode,
  onClose,
  onMove,
}: {
  photos: string[];
  index: number;
  locale: Locale;
  ticketCode: string;
  onClose: () => void;
  onMove: (dir: 1 | -1) => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // aria-modal tanpa ini hanya janji: Tab masih bisa menjelajah halaman di
  // belakang overlay. Fokus dipindah ke dialog saat dibuka, latar dikunci
  // dari gulir, dan fokus dikembalikan ke tombol pemicu saat ditutup.
  useEffect(() => {
    const sebelumnya = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      sebelumnya?.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onMove(1);
      if (e.key === "ArrowLeft") onMove(-1);
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const aktif = document.activeElement;
        if (e.shiftKey && (aktif === first || aktif === dialogRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && aktif === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onMove]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        onClick={onClose}
        aria-label={locale === "en" ? "Close photo viewer" : "Tutup penampil foto"}
        className="absolute inset-0 cursor-zoom-out bg-black/85"
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`${locale === "en" ? "Photo" : "Foto"} ${index + 1} ${locale === "en" ? "of" : "dari"} ${photos.length} (${ticketCode})`}
        className="menu-in relative w-full max-w-3xl"
      >
        <div className="relative aspect-[4/3] w-full">
          <Image
            key={photos[index]}
            fill
            // Dialog ini max-w-3xl (768 px), bukan selebar layar. sizes
            // 100vw membuat browser mengunduh turunan 2 sampai 3 kali lebih
            // besar dari yang pernah ditampilkan.
            sizes="(max-width: 768px) 100vw, 768px"
            src={photos[index]}
            alt={`${locale === "en" ? "Repair documentation" : "Dokumentasi servis"} ${index + 1}`}
            // object-contain dengan rasio 4/3 di wrapper: foto servis bisa
            // potret atau landscape. Wrapper menjaga proporsi, object-contain
            // menjaga isi foto utuh tanpa terpotong. Batas 80vh dipasang di
            // wrapper supaya layar pendek tidak membuat halaman bisa digulir.
            className="rounded-xl object-contain"
          />
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="font-mono text-xs font-bold text-white">
            {index + 1} / {photos.length}
          </p>
          <div className="flex items-center gap-2">
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => onMove(-1)}
                  aria-label={locale === "en" ? "Previous photo" : "Foto sebelumnya"}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-[background-color,transform] duration-150 ease-out hover:bg-white/30 motion-safe:active:scale-95"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onMove(1)}
                  aria-label={locale === "en" ? "Next photo" : "Foto berikutnya"}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-[background-color,transform] duration-150 ease-out hover:bg-white/30 motion-safe:active:scale-95"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={locale === "en" ? "Close photo viewer" : "Tutup penampil foto"}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-card text-sm font-extrabold text-ink transition-[background-color,transform] duration-150 ease-out hover:bg-line motion-safe:active:scale-95"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TrackingContent({
  locale,
  initialTicketParam = "",
}: {
  locale: Locale;
  initialTicketParam?: string;
}) {
  const router = useRouter();
  // ?ticket= datang dari server sebagai prop (lihat page.tsx), bukan
  // useSearchParams: halaman tidak lagi CSR-bailout di belakang Suspense.
  // Navigasi router.push tetap memicu render RSC, jadi prop ini berubah dan
  // sinkronisasi paramTiketTerakhir di bawah tetap bekerja.
  const initialTicket = initialTicketParam;

  const { serviceTickets, storeSettings, isLiveBackend, isHydrating } = useStore();
  const [ticketInput, setTicketInput] = useState(initialTicket);
  const [hasSearched, setHasSearched] = useState(initialTicket !== "");
  const [remoteTicket, setRemoteTicket] = useState<ServiceTicket | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  // Pencarian live dari parameter ?ticket= sudah berjalan sejak render
  // pertama, jadi indikator pencarian mulai dari true. Tanpa ini kartu
  // "Kode tidak ketemu" berkedip satu frame sebelum fetch dimulai.
  const [searching, setSearching] = useState(
    () => isLiveBackend && initialTicket.trim() !== ""
  );
  const searchRequestId = useRef(0);
  const [copied, setCopied] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // Perubahan parameter URL saat halaman sudah terbuka (tautan eksternal,
  // tombol Back/Forward) harus menyelaraskan input dan hasil, bukan hanya
  // pencarian live-nya. Penyesuaian saat render (pola resmi React untuk
  // state turunan param), bukan dari effect.
  const [paramTiketTerakhir, setParamTiketTerakhir] = useState(initialTicket);
  if (initialTicket !== paramTiketTerakhir) {
    setParamTiketTerakhir(initialTicket);
    setTicketInput(initialTicket);
    setHasSearched(initialTicket.trim() !== "");
    if (!initialTicket.trim()) {
      // Parameter dihapus (mis. tombol Back ke URL tanpa ?ticket=): hasil
      // lama bukan jawaban untuk kode mana pun lagi, jadi jangan tetap
      // tampil di bawah input yang sudah kosong.
      setRemoteTicket(null);
      setSearchError(null);
    }
  }

  // Hasil pencarian diturunkan saat render (bukan state + effect),
  // sehingga tidak ada setState sinkron di dalam effect.
  const normalized = hasSearched ? ticketInput.trim().toLowerCase() : "";
  const localTicket = normalized
    ? serviceTickets.find((t) => t.ticket_code.toLowerCase() === normalized) || null
    : null;
  const activeTicket = isLiveBackend ? remoteTicket : localTicket;

  // Di backend live, serviceTickets hanya terisi untuk staf yang sudah login.
  // Pengunjung anonim akan melihat array kosong, jadi daftar contoh klik-able
  // tidak boleh bergantung pada data itu.
  const exampleCodes = serviceTickets
    .slice(0, 3)
    .map((item) => item.ticket_code);

  const performSearch = useCallback(async (code: string) => {
    const normalizedCode = code.trim();
    if (!normalizedCode) return;
    const requestId = ++searchRequestId.current;
    setHasSearched(true);
    setSearchError(null);
    // Hasil lama dibersihkan supaya tidak tampil sebagai jawaban atas kode
    // baru selama pencarian berjalan (placeholder searching yang tampil).
    setRemoteTicket(null);

    if (!isLiveBackend) return;

    // Tombol dinonaktifkan selama pencarian live berjalan supaya klik ganda
    // tidak memotong kuota rate limit lacak dua kali. Guard requestId di
    // finally menjaga hasil lama tidak mematikan indikator pencarian baru.
    setSearching(true);
    try {
      const result = await trackTicketPublic(normalizedCode);
      if (requestId !== searchRequestId.current) return;
      if (!result.ok) {
        setRemoteTicket(null);
        setSearchError(result.error);
        return;
      }

      const data = result.data;
      setRemoteTicket({
      id: 0,
      ticket_code: data.ticket_code,
      customer_id: null,
      customer_name: "",
      customer_phone: "",
      technician_id: null,
      device_model: data.device_model,
      device_name: data.device_model,
      imei_or_sn: data.imei_or_sn,
      imei: data.imei_or_sn,
      issue_notes: "",
      repair_status: data.repair_status,
      photo_urls: [],
      sparepart_fee: 0,
      labor_fee: 0,
      total_fee: 0,
      warranty_days: data.warranty_days,
      cost_breakdown: [],
      created_at: data.created_at,
      updated_at: data.updated_at,
      picked_up_at: data.picked_up_at,
      });
    } catch {
      if (requestId !== searchRequestId.current) return;
      setRemoteTicket(null);
      setSearchError(
        locale === "en"
          ? "Tracking service is unreachable. Try again in a moment."
          : "Layanan pelacakan sedang tidak dapat dihubungi. Coba lagi sebentar."
      );
    } finally {
      if (requestId === searchRequestId.current) setSearching(false);
    }
  }, [isLiveBackend, locale]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = ticketInput.trim();
    if (!code) return;
    router.push(`/${locale}/tracking?ticket=${encodeURIComponent(code)}`);
    // Di mode live, perubahan ?ticket= memicu effect di bawah yang mencari
    // sekali. Memanggil performSearch di sini juga membuat dua request untuk
    // satu klik dan memotong kuota lacak dua kali. Panggilan langsung hanya
    // perlu saat URL tidak berubah, karena effect tidak akan jalan lagi.
    if (!isLiveBackend || code === initialTicket.trim()) {
      await performSearch(code);
    }
  };

  useEffect(() => {
    if (!isLiveBackend) return;
    const frame = window.requestAnimationFrame(() => {
      if (!initialTicket.trim()) {
        // Parameter dihapus saat pencarian live masih berjalan: buang hasil
        // yang mungkin mendarat belakangan dan matikan indikatornya.
        searchRequestId.current++;
        setSearching(false);
        return;
      }
      void performSearch(initialTicket);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialTicket, isLiveBackend, performSearch]);

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Izin clipboard ditolak browser: jangan tampilkan status "tersalin"
      // untuk salinan yang tidak pernah terjadi.
      setCopied(false);
    }
  };

  const currentStepIndex = activeTicket
    ? WORKFLOW_STEPS.findIndex((s) => s.key === activeTicket.repair_status)
    : -1;

  /* Label status diambil dari langkah yang sama dengan linimasa, bukan dari
     nilai enum. Nilai enum bocor ke teks pengguna sebagai "waiting
     approval", yang membingungkan pelanggan yang membaca halaman ini dalam
     bahasa Indonesia. "cancelled" tidak punya langkah, jadi tetap pakai
     nilai enum-nya sebagai cadangan. */
  const activeStep = currentStepIndex >= 0 ? WORKFLOW_STEPS[currentStepIndex] : null;

  const imeiDisplay = activeTicket
    ? activeTicket.imei_or_sn
      ? activeTicket.imei_or_sn.slice(-4)
      : activeTicket.imei
        ? activeTicket.imei.slice(-4)
        : ""
    : "";

  // FR-B-04: garansi perbaikan berjalan dari serah terima unit. Sebelum
  // diambil, tidak ada tanggal akhir yang bisa dijanjikan, jadi barisnya
  // tidak dirender.
  const warrantyEnd = activeTicket
    ? serviceWarrantyEnd(activeTicket.picked_up_at, activeTicket.warranty_days ?? 30)
    : null;

  const waNumber = cleanWaNumber(storeSettings.whatsapp_number);

  return (
    <div className="bg-paper">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="rise max-w-2xl text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {locale === "en" ? "Where is my repaired phone?" : "HP saya sudah sampai mana?"}
        </h1>
        <p className="rise mt-2 max-w-xl text-sm leading-relaxed text-muted" style={{ animationDelay: "80ms" }}>
          {locale === "en"
            ? "Type the code printed on your receipt. No login needed."
            : "Ketik kode yang tertulis di nota terima. Tanpa perlu login."}
        </p>

        <div className="mt-6 grid items-start gap-4 lg:grid-cols-2">
        <div className="rise rounded-xl border border-line bg-card p-4 sm:p-5" style={{ animationDelay: "160ms" }}>
          <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2">
            <label htmlFor="ticket-code" className="text-xs font-bold text-ink">
              {locale === "en" ? "Receipt code" : "Kode nota servis"}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
                <Input
                  id="ticket-code"
                  type="text"
                  value={ticketInput}
                  onChange={(e) => setTicketInput(e.target.value)}
                  placeholder={TICKET_CODE_EXAMPLE}
                  className="min-h-11 bg-card pl-10 font-mono text-sm uppercase placeholder:text-muted"
                />
              </div>
              <Button
                type="submit"
                disabled={searching}
                aria-busy={searching}
                className="shrink-0 px-6 min-h-11"
              >
                {searching
                  ? locale === "en"
                    ? "Checking..."
                    : "Memeriksa..."
                  : locale === "en"
                    ? "Check"
                    : "Cek nota"}
              </Button>
            </div>
          </form>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{locale === "en" ? "Examples" : "Contoh"}</span>
            {exampleCodes.length > 0 ? (
              exampleCodes.map((code) => (
                <button
                  key={code}
                  onClick={() => {
                    setTicketInput(code);
                    router.push(`/${locale}/tracking?ticket=${code}`);
                    // Sama seperti submit: mode live mencari lewat effect
                    // ?ticket=, jadi panggil langsung hanya bila URL tidak
                    // berubah.
                    if (!isLiveBackend || code === initialTicket.trim()) performSearch(code);
                  }}
                  className="inline-flex min-h-11 items-center rounded-lg bg-paper px-3 py-2.5 font-mono text-accent-deep transition-[background-color,transform] duration-150 ease-out hover:bg-line motion-safe:active:scale-[0.96]"
                >
                  {code}
                </button>
              ))
            ) : (
              // Pengunjung anonim tidak punya akses ke serviceTickets, jadi
              // menampilkan kode yang tidak ada hanya akan membuat mereka
              // mendapat "kode tidak ketemu". Cukup jelaskan polanya saja.
              <span className="font-mono text-muted">
                {locale === "en"
                  ? `SRV-YYYYMMDD-XXXXXXXX, e.g. ${TICKET_CODE_EXAMPLE}`
                  : `SRV-YYYYMMDD-XXXXXXXX, contoh ${TICKET_CODE_EXAMPLE}`}
              </span>
            )}
          </div>
        </div>

        <aside
          className="rise rounded-xl border border-line bg-card p-4 sm:p-5"
          style={{ animationDelay: "240ms" }}
        >
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-ink">
            <Clock className="h-4 w-4 shrink-0 text-accent" />
            {locale === "en" ? "Store hours and WhatsApp" : "Jam operasional dan WhatsApp"}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            {locale === "en"
              ? "If your code is not found or you need help, chat the shop on WhatsApp during store hours."
              : "Kalau kode tidak ketemu atau butuh bantuan, chat toko via WhatsApp di jam operasional."}
          </p>
          <div className="mt-3 space-y-1.5 text-[13px] text-muted">
            <p>
              {locale === "en" ? "Mon to Fri" : "Senin sampai Jumat"}{" "}
              <span className="font-bold text-ink">{storeSettings.opening_hours.monday_friday}</span>
            </p>
            <p>
              {locale === "en" ? "Sat to Sun" : "Sabtu sampai Minggu"}{" "}
              <span className="font-bold text-ink">{storeSettings.opening_hours.saturday_sunday}</span>
            </p>
            {waNumber ? (
              <p className="font-mono">
                WA <span className="font-bold text-ink">{storeSettings.whatsapp_number}</span>
              </p>
            ) : null}
          </div>
          {waNumber ? (
            <ButtonLink
              href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                locale === "en"
                  ? "Hello At Cell, I want to ask about my repair progress."
                  : "Halo At Cell, saya mau tanya progres servis saya."
              )}`}
              target="_blank"
              rel="noreferrer"
              variant="outline"
              size="sm"
              className="mt-4 min-h-11 sm:min-h-10"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Chat WhatsApp
            </ButtonLink>
          ) : null}
        </aside>
        </div>

        {(searching || isHydrating) && hasSearched && (
          <div
            role="status"
            className="menu-in mx-auto mt-5 flex min-h-[640px] max-w-2xl flex-col items-center justify-center rounded-xl border border-dashed border-line bg-card p-8 text-center"
          >
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft">
              <Search className="h-5 w-5 animate-pulse text-accent-deep" />
            </span>
            <p className="text-sm font-extrabold text-ink">
              {locale === "en" ? "Looking up your ticket code..." : "Mencari kode tiket kamu..."}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
              {locale === "en"
                ? "Checking the newest repair status at the counter."
                : "Mengecek status servis terbaru di konter."}
            </p>
          </div>
        )}

        {hasSearched && !activeTicket && !searching && !isHydrating && (
          <div className="menu-in mx-auto mt-5 max-w-2xl rounded-xl border border-dashed border-bad/40 bg-card p-8 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-bad-bg">
              <AlertCircle className="h-6 w-6 text-bad" />
            </span>
            <h2 className="mt-3 text-base font-extrabold text-ink">
              {locale === "en" ? "Ticket code not found" : "Kode tidak ketemu"}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted">
              {searchError ||
                (locale === "en"
                  ? "Double-check the letters and numbers. If it still isn't found, chat the shop on WhatsApp."
                  : "Cek lagi huruf dan angkanya. Kalau tetap tidak ketemu, chat toko via WhatsApp.")}
            </p>
          </div>
        )}

        {activeTicket && (
          <div className="rise mt-5 space-y-4">
            <div className="print-area rounded-xl border border-line bg-card p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-4 border-b border-line pb-5 md:flex-row md:items-center">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-accent px-2.5 py-1 font-mono text-xs font-bold text-white">
                      {activeTicket.ticket_code}
                    </span>
                    <button
                      onClick={() => copyToClipboard(activeTicket.ticket_code)}
                      className="rounded p-1 text-muted transition-[color,transform] duration-150 ease-out hover:text-ink motion-safe:active:scale-95"
                      title={locale === "en" ? "Copy code" : "Salin kode"}
                      aria-label={locale === "en" ? "Copy receipt code" : "Salin kode nota"}
                    >
                      {copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4" />}
                    </button>
                  </div>
                  <h2 className="mt-2 flex items-center gap-2 text-xl font-extrabold text-ink">
                    <Smartphone className="h-5 w-5 text-accent" />
                    {activeTicket.device_model}
                  </h2>
                  {imeiDisplay ? (
                    <p className="mt-0.5 font-mono text-xs text-muted">IMEI {imeiDisplay}</p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={
                      activeTicket.repair_status === "completed" || activeTicket.repair_status === "picked_up"
                        ? "success"
                        : activeTicket.repair_status === "cancelled"
                          ? "destructive"
                          : "warning"
                    }
                  >
                    {activeStep
                      ? locale === "en"
                        ? activeStep.verbEn
                        : activeStep.verbId
                      : activeTicket.repair_status.replace(/_/g, " ")}
                  </Badge>
                  {!isLiveBackend ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        if (!activeTicket) return;
                        const { openNotaPrintWindow, buildServiceNotaHtml } =
                          await import("@/lib/print-nota");
                        return openNotaPrintWindow(
                          `${locale === "en" ? "Receipt" : "Nota"} ${activeTicket.ticket_code}`,
                          buildServiceNotaHtml({
                            ticket: activeTicket,
                            storeName: "At Cell",
                            address: storeSettings.address,
                            phone: `${storeSettings.whatsapp_number} / ${storeSettings.phone_number}`,
                          }));
                      }}
                      className="no-print"
                    >
                      <Printer className="h-4 w-4" />
                      {locale === "en" ? "Print receipt" : "Cetak nota"}
                    </Button>
                  ) : null}
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-4 pt-5 text-xs sm:grid-cols-4">
                {!isLiveBackend ? (
                  <div>
                    <dt className="text-muted">{locale === "en" ? "Owner" : "Pemilik"}</dt>
                    <dd className="mt-0.5 font-bold text-ink">{activeTicket.customer_name}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-muted">{locale === "en" ? "Checked in" : "Masuk"}</dt>
                  <dd className="mt-0.5 font-bold text-ink">{formatDate(activeTicket.created_at, locale)}</dd>
                </div>
                <div>
                  <dt className="text-muted">{locale === "en" ? "Last update" : "Update terakhir"}</dt>
                  <dd className="mt-0.5 font-bold text-ink">{formatDate(activeTicket.updated_at, locale)}</dd>
                </div>
                <div>
                  <dt className="text-muted">{locale === "en" ? "Service warranty" : "Garansi servis"}</dt>
                  <dd className="mt-0.5 flex items-center gap-1 font-bold text-good">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {activeTicket.warranty_days || 30} {locale === "en" ? "days" : "hari"}
                  </dd>
                  {warrantyEnd && (
                    <p className="mt-0.5 text-xs text-muted">
                      {locale === "en" ? (
                        <>Valid until {formatDateOnly(warrantyEnd, locale)}</>
                      ) : (
                        <>Berlaku sampai {formatDateOnly(warrantyEnd, locale)}</>
                      )}
                    </p>
                  )}
                </div>
              </dl>

              {!isLiveBackend ? (
                <div className="mt-4 rounded-lg bg-paper p-3.5 text-xs">
                  <p className="font-bold text-ink">{locale === "en" ? "Reported issue" : "Keluhan awal"}</p>
                  <p className="mt-0.5 leading-relaxed text-muted">{activeTicket.issue_notes}</p>
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-line bg-card p-5 sm:p-6">
              <h2 className="text-base font-extrabold text-ink">
                {locale === "en" ? "Repair progress" : "Progres pengerjaan"}
              </h2>
              <ul className="mt-4">
                {WORKFLOW_STEPS.map((step, idx) => {
                  const isDone = currentStepIndex > idx || activeTicket.repair_status === "picked_up";
                  const isCurrent = currentStepIndex === idx;
                  return (
                    <li key={step.key} className="relative flex items-start gap-4 pb-6 last:pb-0">
                      {idx !== WORKFLOW_STEPS.length - 1 && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-4 top-9 h-[calc(100%-2rem)] w-px ${isDone ? "bg-good" : "bg-line"}`}
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-[background-color,box-shadow] duration-300 ${
                          isDone
                            ? "bg-good text-white"
                            : isCurrent
                              ? "bg-accent text-white ring-4 ring-accent-soft"
                              : "border border-line bg-paper text-muted"
                        }`}
                      >
                        {isDone || isCurrent ? <Check className="h-4 w-4" /> : null}
                      </span>
                      <div>
                        <p className={`flex flex-wrap items-center gap-2 text-sm font-bold ${isCurrent ? "text-accent-deep" : isDone ? "text-ink" : "text-muted"}`}>
                          {locale === "en" ? step.verbEn : step.verbId}
                          {isCurrent && (
                            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-extrabold text-accent-deep">
                              {locale === "en" ? "Current step" : "Posisi sekarang"}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed text-muted">
                          {locale === "en" ? step.descEn : step.descId}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <FileText className="h-4 w-4 text-accent" />
                    {locale === "en" ? "Cost breakdown" : "Rincian biaya"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  {!isLiveBackend ? (
                    <>
                      <div className="flex justify-between border-b border-line py-2">
                        <span className="text-muted">{locale === "en" ? "Spare part" : "Sparepart"}</span>
                        <span className="font-bold text-ink">{formatIDR(activeTicket.sparepart_fee)}</span>
                      </div>
                      <div className="flex justify-between border-b border-line py-2">
                        <span className="text-muted">{locale === "en" ? "Technician fee" : "Jasa teknisi"}</span>
                        <span className="font-bold text-ink">{formatIDR(activeTicket.labor_fee)}</span>
                      </div>
                      <div className="flex justify-between rounded-lg bg-paper p-3 text-sm font-extrabold text-ink">
                        <span>Total</span>
                        <span className="text-accent-deep">{formatIDR(activeTicket.total_fee)}</span>
                      </div>
                      <p className="pt-1 text-[11px] text-muted">
                        {locale === "en"
                          ? "Pay at the At Cell counter when you pick up your phone."
                          : "Bayar saat ambil HP di kasir At Cell."}
                      </p>
                    </>
                  ) : (
                    <p className="rounded-lg bg-paper p-3 leading-relaxed text-muted">
                      {locale === "en"
                        ? "Cost details can be confirmed directly at the At Cell counter."
                        : "Rincian biaya dapat dikonfirmasi langsung ke kasir At Cell."}
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Camera className="h-4 w-4 text-accent" />
                    {locale === "en" ? "Documentation photos" : "Foto dokumentasi"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {!isLiveBackend && activeTicket.photo_urls && activeTicket.photo_urls.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3">
                      {activeTicket.photo_urls.map((photo, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setLightboxIndex(i)}
                          aria-label={
                            locale === "en"
                              ? `Enlarge photo ${i + 1} of ${activeTicket.photo_urls.length}`
                              : `Perbesar foto ${i + 1} dari ${activeTicket.photo_urls.length}`
                          }
                          className="group relative h-36 cursor-zoom-in overflow-hidden rounded-lg border border-line bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Image
                            fill
                            // 144px itu tinggi thumbnail, bukan lebarnya.
                            // Lebar sebenarnya mengikuti grid: satu kolom di
                            // layar sempit, tiga di lebar penuh card
                            // max-w-4xl. Salah di sini membuat browser
                            // mengunduh turunan kecil lalu memperbesar,
                            // dan hasilnya buram tepat di layar besar.
                            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                            src={photo}
                            alt={locale === "en" ? `Repair documentation ${i + 1}` : `Dokumentasi servis ${i + 1}`}
                            className="h-full w-full object-cover transition-transform duration-200 motion-safe:group-hover:scale-[1.03] group-active:scale-100"
                          />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-line bg-paper py-8 text-center text-xs text-muted">
                      <Camera className="mx-auto mb-2 h-8 w-8 text-line" />
                      {isLiveBackend
                        ? locale === "en"
                          ? "Service photos are not shown on the public page."
                          : "Foto servis tidak ditampilkan pada halaman publik."
                        : locale === "en"
                          ? "No photos for this receipt yet."
                          : "Belum ada foto untuk nota ini."}
                    </div>
                  )}
                  <ButtonLink
                    href={`https://wa.me/${cleanWaNumber(storeSettings.whatsapp_number)}?text=${encodeURIComponent(
                      locale === "en"
                        ? `Hi At Cell, I would like to ask about the repair progress for ticket ${activeTicket.ticket_code} (${activeTicket.device_model}).`
                        : `Halo At Cell, saya mau tanya progres servis ${activeTicket.ticket_code} (${activeTicket.device_model}).`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    variant="outline"
                    size="sm"
                    className="w-full"
                  >
                    {locale === "en" ? "Ask a technician on WhatsApp" : "Tanya teknisi via WhatsApp"}
                  </ButtonLink>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {activeTicket && lightboxIndex !== null && activeTicket.photo_urls && (
          <Lightbox
            photos={activeTicket.photo_urls}
            index={Math.min(lightboxIndex, activeTicket.photo_urls.length - 1)}
            locale={locale}
            ticketCode={activeTicket.ticket_code}
            onClose={() => setLightboxIndex(null)}
            onMove={(dir) =>
              setLightboxIndex((prev) =>
                prev === null
                  ? prev
                  : (prev + dir + activeTicket.photo_urls.length) % activeTicket.photo_urls.length
              )
            }
          />
        )}
      </div>
    </div>
  );
}
