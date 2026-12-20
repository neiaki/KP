"use client";

import React, { useEffect, useRef, useState } from "react";
import { Locale } from "@/lib/translations";
import { cn, formatIDR } from "@/lib/utils";
import { cleanWaNumber } from "@/lib/wa";
import { useStore } from "@/context/store-context";
import { Smartphone, ShieldCheck, Send, BadgeCheck, AlertCircle, Upload, X, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  buildTradeInMessage,
  conditionLabel,
  resolveTradeInTarget,
} from "@/lib/trade-in-request";
import {
  DEFAULT_TRADE_IN_RULES,
  estimateTradeIn,
  resolveTradeInOptions,
  storageLabel,
} from "@/lib/trade-in-pricing";

const MAX_PHOTOS = 4;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/*
 * CardTitle di components/ui/card.tsx selalu merender <h3>. Di halaman ini
 * kedua kartu adalah section utama, jadi levelnya harus h2 supaya tidak ada
 * lompatan dari h1. Pembaca layar berpindah antar level heading, jadi level
 * h2 yang hilang berarti dua section ini terbaca sebagai anak dari h1.
 *
 * components/ui/ milik shadcn dan tidak boleh diubah, jadi tag-nya diturunkan
 * di sini. Kelas di bawah sengaja meniru CardTitle supaya tampilan tetap sama;
 * kalau CardTitle berubah, classes ini ikut disamakan.
 */
const SECTION_TITLE_CLASS = "text-lg font-extrabold leading-none tracking-tight text-ink";

function SectionTitle({ className, children }: { className?: string; children: React.ReactNode }) {
  return <h2 className={cn(SECTION_TITLE_CLASS, className)}>{children}</h2>;
}

type Photo = { url: string; name: string };

export function TradeInContent({
  locale,
  unitParam,
}: {
  locale: Locale;
  // Nilai ?unit= dari server page. Dulu dibaca di sini dengan hook
  // pencarian URL bawaan Next, yang keuntungannya tidak ada untuk satu
  // param ini tetapi biayanya adalah batas Suspense yang membuat konten
  // menyusul shell dan menggeser footer (CLS U2).
  unitParam: string | null;
}) {
  const { storeSettings, products, inventoryUnits } = useStore();
  // Handset etalase yang sedang dilihat sebelum menekan "Tukar tambah" di
  // kartu produk. Null kalau halaman dibuka dari navbar atau footer, yang
  // memang tidak punya unit etalase di belakangnya.
  const target = resolveTradeInTarget(unitParam, inventoryUnits, products);
  const en = locale === "en";

  const [deviceModel, setDeviceModel] = useState("iPhone 12");
  const [storageGb, setStorageGb] = useState(128);
  const [screenCondition, setScreenCondition] = useState<"good" | "minor_scratches" | "cracked">("good");
  const [bodyCondition, setBodyCondition] = useState<"flawless" | "minor_dents" | "heavy_wear">("minor_dents");
  const [batteryHealth, setBatteryHealth] = useState(85);
  const [biometricWorks, setBiometricWorks] = useState(true);
  const [cameraWorks, setCameraWorks] = useState(true);
  const [boxIncluded, setBoxIncluded] = useState(true);
  const [imei, setImei] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  // Cermin photos terbaru untuk cleanup unmount: effect dengan deps kosong
  // hanya melihat isi awal (kosong), jadi blob yang dibuat belakangan bocor.
  const photosRef = useRef<Photo[]>([]);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  const [error, setError] = useState("");

  // Pilihan model berasal dari katalog yang bisa diubah staf. Selama
  // snapshot belum tiba (atau katalog kosong), resolveTradeInOptions
  // memakai daftar bawaan lama supaya halaman tidak pernah kosong.
  const tradeInOptions = resolveTradeInOptions(products);
  const effectiveModel = tradeInOptions.some((o) => o.value === deviceModel)
    ? deviceModel
    : (tradeInOptions[0]?.value ?? deviceModel);
  const activeOption =
    tradeInOptions.find((o) => o.value === effectiveModel) ?? tradeInOptions[0];
  const activeStorages = activeOption ? activeOption.storages : [128];

  // Storage yang tidak tersedia pada model baru dikembalikan ke defaultnya.
  const changeModel = (model: string) => {
    setDeviceModel(model);
    const next = tradeInOptions.find((o) => o.value === model);
    if (next && !next.storages.includes(storageGb)) {
      setStorageGb(next.storages.includes(128) ? 128 : next.storages[0]);
    }
  };

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const picked = Array.from(files);
    if (photos.length + picked.length > MAX_PHOTOS) {
      setError(
        en
          ? `Maximum ${MAX_PHOTOS} photos. Remove one first to add another.`
          : `Maksimal ${MAX_PHOTOS} foto. Hapus satu dulu untuk tambah lagi.`
      );
      return;
    }
    for (const f of picked) {
      if (!f.type.startsWith("image/")) {
        setError(en ? `${f.name} is not an image file.` : `${f.name} bukan file gambar.`);
        return;
      }
      if (f.size > MAX_PHOTO_BYTES) {
        setError(
          en
            ? `${f.name} is over 5MB. Pick a smaller photo.`
            : `${f.name} lebih dari 5MB. Pilih foto yang lebih kecil.`
        );
        return;
      }
    }
    setError("");
    setPhotos((prev) => [...prev, ...picked.map((f) => ({ url: URL.createObjectURL(f), name: f.name }))]);
  };

  const removePhoto = (url: string) => {
    setPhotos((prev) => {
      const gone = prev.find((p) => p.url === url);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((p) => p.url !== url);
    });
  };

  useEffect(() => {
    return () => {
      photosRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const calculateValuation = () =>
    estimateTradeIn(
      {
        basePrice: activeOption?.basePrice ?? 3500000,
        storageGb,
        screenCondition,
        bodyCondition,
        batteryHealth,
        biometricWorks,
        cameraWorks,
        boxIncluded,
      },
      DEFAULT_TRADE_IN_RULES
    );

  const estimatedValue = calculateValuation();
  // Selisih terhadap unit target adalah pertanyaan pertama pembeli tukar
  // tambah: berapa yang masih harus dibayar, atau berapa yang kembali.
  // Target hanya ada kalau halaman dibuka dari kartu etalase (?unit=).
  const selisihTarget = target !== null ? target.price - estimatedValue : 0;
  const androidWaHref = `https://wa.me/${cleanWaNumber(
    storeSettings.whatsapp_number
  )}?text=${encodeURIComponent(
    en
      ? "Hello At Cell, I want to trade in an Android phone. My model is:"
      : "Halo At Cell, saya mau tukar tambah HP Android. Model HP saya:"
  )}`;
  const deviceLabel = `${effectiveModel} ${storageLabel(storageGb)}`;
  const grade =
    screenCondition === "good" && bodyCondition === "flawless"
      ? en
        ? "Grade A, mint"
        : "Grade A, mulus"
      : screenCondition === "cracked"
        ? en
          ? "Grade C, needs repair"
          : "Grade C, perlu servis"
        : en
          ? "Grade B, fair"
          : "Grade B, wajar";

  const screenOptions = [
    { key: "good", label: en ? "Flawless" : "Mulus" },
    { key: "minor_scratches", label: en ? "Light scratches" : "Lecet halus" },
    { key: "cracked", label: en ? "Cracked" : "Retak" },
  ] as const;

  const bodyOptions = [
    { key: "flawless", label: en ? "Flawless" : "Mulus" },
    { key: "minor_dents", label: en ? "Light dents" : "Lecet dikit" },
    { key: "heavy_wear", label: en ? "Heavy wear" : "Lecet berat" },
  ] as const;

  const optionGroups = tradeInOptions.reduce<
    Array<{ brand: string; options: typeof tradeInOptions }>
  >((acc, option) => {
    const group = acc.find((g) => g.brand === option.brand);
    if (group) group.options.push(option);
    else acc.push({ brand: option.brand, options: [option] });
    return acc;
  }, []);
  const hasNonAppleOption = tradeInOptions.some(
    (o) => o.brand.toLowerCase() !== "apple"
  );

  const checks = [
    { checked: biometricWorks, set: setBiometricWorks, label: en ? "Face ID or fingerprint works" : "Face ID atau fingerprint normal" },
    { checked: cameraWorks, set: setCameraWorks, label: en ? "Front and back cameras clear" : "Kamera depan belakang jernih" },
    { checked: boxIncluded, set: setBoxIncluded, label: en ? "Box and cable included" : "Dus dan kabel masih ada" },
  ];

  const optionClass = (active: boolean, danger = false) =>
    `min-h-11 rounded-lg border p-3 text-left text-xs font-semibold transition-[border-color,background-color,color,transform] duration-150 ease-out motion-safe:active:scale-[0.98] ${
      active
        ? danger
          ? "border-bad bg-bad-bg font-bold text-bad ring-1 ring-bad"
          : "border-accent bg-accent-soft font-bold text-accent-deep ring-1 ring-accent"
        : "border-line bg-card text-muted hover:border-accent hover:bg-paper hover:text-ink"
    }`;

  const selectClass =
    "min-h-11 w-full cursor-pointer rounded-lg border border-line bg-card px-2.5 text-sm font-medium text-ink transition-[border-color,box-shadow] duration-150 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent";

  const submitViaWa = () => {
    const cleanImei = imei.trim();
    if (cleanImei !== "" && !/^\d{15}$/.test(cleanImei)) {
      setError(
        en ? "IMEI must be exactly 15 digits, or leave it empty." : "IMEI wajib tepat 15 digit angka, atau kosongkan saja."
      );
      return;
    }
    setError("");
    const cleanWa = cleanWaNumber(storeSettings.whatsapp_number);
    const text = buildTradeInMessage({
      locale,
      oldPhone: deviceLabel,
      estimate: estimatedValue,
      grade,
      imei: cleanImei,
      photoCount: photos.length,
      target,
    });
    window.open(`https://wa.me/${cleanWa}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="bg-paper">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="rise max-w-2xl text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {en ? "What is your old phone worth?" : "HP lama Anda laku berapa?"}
        </h1>
        <p className="rise mt-2 max-w-xl text-sm leading-relaxed text-muted" style={{ animationDelay: "80ms" }}>
          {en
            ? "Answer honestly, get the estimate, then bring the phone in for a physical check."
            : "Isi kondisinya sejujurnya, dapat taksirannya, lalu bawa HP-nya ke konter untuk cek fisik."}
        </p>

        <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="rise lg:col-span-2" style={{ animationDelay: "160ms" }}>
            <Card>
              <CardHeader>
                <SectionTitle className="flex items-center gap-2 text-base">
                  <Smartphone className="h-4 w-4 text-accent" />
                  {en ? "Your old phone condition" : "Kondisi HP lama"}
                </SectionTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex items-start gap-1.5 rounded-lg bg-accent-soft p-2.5 text-left text-xs leading-relaxed text-accent-deep">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <p>
                      {hasNonAppleOption
                        ? en
                          ? "Models listed below are accepted for trade-in. Final estimate after a physical check at the counter."
                          : "Model pada daftar di bawah ini menerima tukar tambah. Taksiran final setelah cek fisik di konter."
                        : en
                          ? "Trade-in currently accepts iPhone 11 and newer only."
                          : "Tukar tambah saat ini hanya menerima iPhone 11 ke atas."}
                    </p>
                    <p className="mt-1">
                      <a
                        href={androidWaHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center font-bold underline underline-offset-2"
                      >
                        {en ? "Have an Android? Ask on WhatsApp first." : "Punya Android? Tanya dulu via WhatsApp."}
                      </a>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="tt-model" className="mb-1 block text-xs font-bold text-ink">
                      {en ? "Phone model" : "Tipe HP"}
                    </label>
                    <select
                      id="tt-model"
                      value={effectiveModel}
                      onChange={(e) => changeModel(e.target.value)}
                      className={selectClass}
                    >
                      {optionGroups.map((group) => (
                        <optgroup key={group.brand} label={group.brand}>
                          {group.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.value}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tt-storage" className="mb-1 block text-xs font-bold text-ink">
                      {en ? "Storage" : "Penyimpanan"}
                    </label>
                    <select
                      id="tt-storage"
                      value={storageGb}
                      onChange={(e) => setStorageGb(Number(e.target.value))}
                      className={selectClass}
                    >
                      {activeStorages.map((gb) => (
                        <option key={gb} value={gb}>
                          {storageLabel(gb)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold text-ink" id="tt-screen">
                    {en ? "Screen and glass" : "Layar dan kaca"}
                  </p>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-labelledby="tt-screen">
                    {screenOptions.map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        onClick={() => setScreenCondition(o.key)}
                        aria-pressed={screenCondition === o.key}
                        className={optionClass(screenCondition === o.key, o.key === "cracked")}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold text-ink" id="tt-body">
                    {en ? "Body and bezel" : "Bodi dan bezel"}
                  </p>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-labelledby="tt-body">
                    {bodyOptions.map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        onClick={() => setBodyCondition(o.key)}
                        aria-pressed={bodyCondition === o.key}
                        className={optionClass(bodyCondition === o.key, o.key === "heavy_wear")}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor="tt-bh" className="text-xs font-bold text-ink">
                      {en ? "Battery health" : "Kesehatan baterai"}
                    </label>
                    <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-extrabold tabular-nums text-accent-deep">
                      {batteryHealth}%
                    </span>
                  </div>
                  <input
                    id="tt-bh"
                    type="range"
                    min="50"
                    max="100"
                    value={batteryHealth}
                    onChange={(e) => setBatteryHealth(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-accent"
                  />
                  <p className="mt-1 text-xs text-muted">
                    {en
                      ? "Move it to your phone's actual condition. The technician rechecks it at the counter before the final price."
                      : "Geser ke kondisi baterai HP kamu. Teknisi mengecek ulang di konter sebelum harga final."}
                  </p>
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold text-ink">
                    {en ? "Functions and box" : "Fungsi dan kelengkapan"}
                  </p>
                  <div className="space-y-2 text-xs">
                    {checks.map((row) => (
                      <label key={row.label} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-paper p-2.5 transition-[border-color,box-shadow] duration-150 hover:border-accent focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
                        <input
                          type="checkbox"
                          checked={row.checked}
                          onChange={(e) => row.set(e.target.checked)}
                          className="h-4 w-4 rounded accent-accent"
                        />
                        <span className="font-medium text-ink">{row.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-bold text-ink" id="tt-photos">
                    {en ? `Condition photos${photos.length > 0 ? ` (${photos.length}/${MAX_PHOTOS})` : ""}` : `Foto kondisi barang${photos.length > 0 ? ` (${photos.length}/${MAX_PHOTOS})` : ""}`}
                  </p>
                  {photos.length > 0 && (
                    <div className="mb-2 grid grid-cols-4 gap-2" role="group" aria-labelledby="tt-photos">
                      {photos.map((p) => (
                        <div key={p.url} className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-card">
                          {/* p.url adalah object URL dari
                              URL.createObjectURL(file) di browser, jadi
                              optimizer server tidak pernah bisa menjangkaunya:
                              URL itu hanya hidup di satu tab. Memaksanya lewat
                              /_next/image akan menambah satu round-trip dan
                              satu request yang pasti gagal. <img> adalah
                              alat yang tepat di sini, bukan kelalaian. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.url} alt={en ? `Condition photo preview: ${p.name}` : `Pratinjau foto kondisi: ${p.name}`} className="h-full w-full object-cover transition-transform duration-200 ease-out motion-safe:group-hover:scale-[1.03]" />
                          <button
                            type="button"
                            onClick={() => removePhoto(p.url)}
                            aria-label={en ? `Remove ${p.name}` : `Hapus ${p.name}`}
                            className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white transition-[background-color,transform] duration-150 ease-out hover:bg-black/80 motion-safe:active:scale-95"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {/* Input file disembunyikan secara visual, jadi fokus
                      keyboard-nya harus terlihat di label: input ditaruh
                      lebih dulu supaya `peer` bisa menyalakan ring di label. */}
                  <input
                    id="tt-photo-input"
                    type="file"
                    accept="image/*"
                    multiple
                    className="peer sr-only"
                    onChange={(e) => {
                      addPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <label
                    htmlFor="tt-photo-input"
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line bg-card px-4 py-3 text-xs font-bold text-muted transition-[border-color,color,transform] duration-150 ease-out hover:border-accent hover:text-accent-deep motion-safe:active:scale-[0.99] peer-focus-visible:border-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
                  >
                    <Upload className="h-4 w-4" />
                    {en ? "Upload photos (max 4, 5MB each)" : "Upload foto (maks 4, tiap 5MB)"}
                  </label>
                  <p className="mt-1 text-xs text-muted">
                    {en
                      ? "Photos help the counter check go faster. You send them manually in the WhatsApp chat after tapping submit."
                      : "Foto bikin cek di konter lebih cepat. Foto dikirim manual di chat WhatsApp setelah tombol ajukan ditekan."}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {en
                      ? "Helpful shots: front, back, screen on, and a screenshot of the *#06# dial screen showing the IMEI."
                      : "Foto yang membantu: depan, belakang, layar menyala, dan tangkapan layar dial *#06# yang menunjukkan IMEI."}
                  </p>
                </div>

                <div>
                  <label htmlFor="tt-imei" className="mb-1 block text-xs font-bold text-ink">
                    {en ? "IMEI (optional)" : "IMEI (opsional)"}
                  </label>
                  <Input
                    id="tt-imei"
                    value={imei}
                    onChange={(e) => setImei(e.target.value.replace(/\D/g, "").slice(0, 15))}
                    placeholder={en ? "15 digits, e.g. 352948110293841" : "15 digit, mis. 352948110293841"}
                    inputMode="numeric"
                    className="min-h-11 bg-card font-mono text-sm font-medium"
                  />
                  <p className="mt-1 text-xs text-muted">
                    {en
                      ? "Dial *#06# to see it. Speeds up the counter check."
                      : "Tekan *#06# untuk melihatnya. Mempercepat cek di konter."}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="lg:sticky lg:top-24 lg:self-start">
            <Card className="border-dashed">
              <CardHeader className="border-b border-dashed border-line pb-3">
                <SectionTitle className="flex items-center justify-center gap-1.5 text-center text-sm text-muted">
                  <BadgeCheck className="h-4 w-4 text-accent" />
                  {en ? "Trade-in estimate" : "Taksiran tukar tambah"}
                </SectionTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-5 text-center">
                <div>
                  <p className="font-mono text-3xl font-bold tracking-tight text-accent-deep">
                    {formatIDR(estimatedValue)}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {deviceLabel} · {grade}
                  </p>
                </div>
                {target !== null && (
                  <div className="rounded-lg border border-line bg-paper px-3 py-2.5 text-left">
                    <p className="text-xs font-bold text-muted">
                      {en ? "Trading up to" : "Tukar ke"}
                    </p>
                    <p className="text-sm font-extrabold leading-snug text-ink">
                      {target.brand} {target.modelName}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {conditionLabel(target.condition, locale)} · {formatIDR(target.price)}
                    </p>
                    <p className="mt-1.5 border-t border-dashed border-line pt-1.5 text-xs font-bold text-ink">
                      {selisihTarget > 0
                        ? `${en ? "You add " : "Kamu menambah "}${formatIDR(selisihTarget)}`
                        : selisihTarget < 0
                          ? `${en ? "You receive back " : "Kamu menerima kembali "}${formatIDR(-selisihTarget)}`
                          : en
                            ? "Exactly even, nothing to add"
                            : "Pas, tanpa kurang lebih"}
                    </p>
                  </div>
                )}
                {error !== "" && (
                  <p role="alert" className="menu-in flex items-start gap-1.5 rounded-lg bg-bad-bg p-2.5 text-left text-xs font-bold leading-relaxed text-bad">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {error}
                  </p>
                )}
                <p className="flex items-start gap-1.5 rounded-lg bg-good-bg p-2.5 text-left text-xs leading-relaxed text-good">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {en
                    ? "Final price is set at the counter after physical and IMEI check. This estimate is free."
                    : "Angka final diputuskan di konter setelah cek fisik dan IMEI. Taksiran ini gratis."}
                </p>
                <Button variant="wa" className="w-full py-5" onClick={submitViaWa}>
                  <Send className="h-4 w-4" />
                  {en ? "Submit via WhatsApp" : "Ajukan via WhatsApp"}
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
