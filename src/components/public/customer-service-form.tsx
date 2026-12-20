"use client";

import React, { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useStore } from "@/context/store-context";
import { Locale } from "@/lib/translations";
import { cleanWaNumber } from "@/lib/wa";

/*
 * Form kirim pesan layanan pelanggan sebagai island client.
 *
 * Halaman layanan pelanggan sekarang Server Component; hanya form ini yang
 * butuh state browser (nama, topik, pesan, dan galat validasi). Nomor
 * WhatsApp tujuan dibaca dari store di sini, seperti WaCta, supaya mode
 * demo dan perubahan pengaturan dari portal tetap terbaca tanpa halaman
 * ikut menjadi client. Topik adalah konstanta lokal form, bukan data toko,
 * jadi tidak ikut diteruskan dari server.
 */

const TOPICS_ID = ["Garansi", "Stok HP", "Servis", "Trade-in", "Lainnya"];
const TOPICS_EN = ["Warranty", "Stock", "Repair", "Trade-in", "Other"];

export function CustomerServiceForm({ locale }: { locale: Locale }) {
  const { storeSettings } = useStore();
  const cleanWa = cleanWaNumber(storeSettings.whatsapp_number);
  const topics = locale === "en" ? TOPICS_EN : TOPICS_ID;

  const [name, setName] = useState("");
  // Simpan indeks, bukan label: saat locale berganti lewat navigasi klien,
  // komponen ini tidak remount, jadi label lama ("Garansi") akan tertinggal
  // di daftar topik berbahasa Inggris. Indeks yang sama menunjuk topik yang
  // sepadan di kedua bahasa dan pilihan pengguna tetap terbawa.
  const [topicIndex, setTopicIndex] = useState(0);
  const topic = topics[topicIndex] ?? topics[0];
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const sendViaWa = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) {
      setError(
        locale === "en"
          ? "Fill in your name and message first so we can reply properly."
          : "Isi nama dan pesan dulu supaya kami bisa balas dengan benar."
      );
      return;
    }
    setError("");
    const text =
      locale === "en"
        ? `Hello At Cell, I am ${name.trim()}.\nTopic: ${topic}\n${message.trim()}`
        : `Halo At Cell, saya ${name.trim()}.\nTopik: ${topic}\n${message.trim()}`;
    window.open(`https://wa.me/${cleanWa}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <form onSubmit={sendViaWa} className="mt-4 rounded-xl border border-line bg-card p-5 sm:p-6">
      <div className="grid grid-cols-1 gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="cs-name" className="text-xs font-bold text-ink">
            {locale === "en" ? "Your name" : "Nama Anda"}
          </label>
          <Input
            id="cs-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={locale === "en" ? "e.g. Rizky" : "mis. Rizky"}
            autoComplete="name"
            className="h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <span id="cs-topic-label" className="text-xs font-bold text-ink">
            {locale === "en" ? "Topic" : "Topik"}
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="cs-topic-label">
            {topics.map((t, i) => (
              <button
                key={t}
                type="button"
                onClick={() => setTopicIndex(i)}
                aria-pressed={topic === t}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  topic === t
                    ? "bg-accent text-white"
                    : "border border-line bg-card text-muted hover:border-accent hover:text-ink"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="cs-message" className="text-xs font-bold text-ink">
            {locale === "en" ? "Message" : "Pesan"}
          </label>
          <textarea
            id="cs-message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            placeholder={
              locale === "en"
                ? "e.g. Is the second iPhone 13 with IMEI ending 1029 still available?"
                : "mis. iPhone 13 second IMEI belakang 1029 masih ada?"
            }
            className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent"
          />
          <p className="text-[11px] text-muted">
            {locale === "en"
              ? "Include the model name and IMEI tail for stock questions, or the ticket code for repairs."
              : "Cantumkan nama model dan ekor IMEI untuk tanya stok, atau kode tiket untuk servis."}
          </p>
        </div>
      </div>
      {error !== "" && (
        <p role="alert" className="mt-3 rounded-lg bg-bad-bg px-3 py-2 text-[13px] font-bold text-bad">
          {error}
        </p>
      )}
      <Button type="submit" variant="wa" className="mt-4">
        <Send className="h-4 w-4" />
        {locale === "en" ? "Send via WhatsApp" : "Kirim via WhatsApp"}
      </Button>
    </form>
  );
}
