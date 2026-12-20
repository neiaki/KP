"use client";

import React, { useState, useRef, useEffect } from "react";
import Image from "next/image";
import { useStore } from "@/context/store-context";
import { formatIDR } from "@/lib/utils";
import { TICKET_CODE_EXAMPLE } from "@/lib/ticket-code";
import { cleanWaNumber } from "@/lib/wa";
import {
  MessageCircle,
  X,
  Send,
  ExternalLink,
  Bot,
  Search,
  Smartphone,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/button-link";
import { trackTicketPublic } from "@/lib/actions/service";
import { usePathname } from "next/navigation";

interface ChatMessage {
  id: string;
  sender: "bot" | "user";
  text: string;
  timestamp: string;
  actionLink?: {
    label: string;
    href: string;
  };
}

export function LiveChatWidget() {
  const pathname = usePathname();
  const { storeSettings, serviceTickets, inventoryUnits, productsDeferred, isLiveBackend } = useStore();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"livechat" | "whatsapp">("livechat");
  const [unreadCount, setUnreadCount] = useState(1);

  // Chat conversation state
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "m-welcome",
      sender: "bot",
      text: `Halo! Selamat datang di Layanan Pelanggan ${storeSettings.store_name}. Ada yang bisa kami bantu seputar stok smartphone, estimasi biaya servis, atau tukar tambah?`,
      timestamp: "Baru saja",
    },
  ]);
  const [inputMessage, setInputMessage] = useState("");
  const [isTyping, setIsTyping] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  // Jumlah balasan bot yang masih menunggu: indikator mengetik hanya mati
  // bila semua balasan selesai, bukan balasan pertama yang selesai.
  const balasanPendingRef = useRef(0);

  useEffect(() => {
    if (isOpen) {
      const kurangiGerak = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      messagesEndRef.current?.scrollIntoView({
        behavior: kurangiGerak ? "auto" : "smooth",
      });
    }
  }, [isOpen, messages]);

  const handleSendMessage = (textToSend?: string) => {
    const text = textToSend || inputMessage;
    if (!text.trim()) return;

    const userMsg: ChatMessage = {
      id: `m-user-${Date.now()}`,
      sender: "user",
      text: text.trim(),
      timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInputMessage("");
    balasanPendingRef.current += 1;
    setIsTyping(true);

    // Smart Bot response processing
    setTimeout(() => {
      void (async () => {
      const lower = text.toLowerCase();
      let reply = "";
      let actionLink: { label: string; href: string } | undefined;

      // Cocokkan kode resi: 4 angka (format lama) atau 8 karakter base32.
      const ticketMatch = text.match(/SRV-\d{8}-(?:\d{4}|[0-9A-HJKMNP-TV-Z]{8})/i);
      if (ticketMatch) {
        const ticketCode = ticketMatch[0].toUpperCase();
        if (isLiveBackend) {
          // Pengunjung live tidak pernah punya serviceTickets di store, jadi
          // pencarian lokal selalu kosong. Pakai endpoint lacak publik yang
          // sama dengan halaman tracking: hasilnya bertopeng dan tanpa fee.
          const hasil = await trackTicketPublic(ticketCode);
          if (hasil.ok) {
            reply = `Ditemukan tiket [${hasil.data.ticket_code}] untuk unit ${hasil.data.device_model}. Status saat ini: ${hasil.data.repair_status.toUpperCase()}. Rincian biaya ada di halaman pelacakan.`;
            actionLink = {
              label: "Buka Detail Pelacakan Linimasa",
              href: `/id/tracking?ticket=${hasil.data.ticket_code}`,
            };
          } else if (hasil.error.includes("tidak ditemukan")) {
            reply = `Maaf, kode tiket ${ticketCode} tidak ditemukan di database Meja Servis At Cell. Mohon periksa kembali nomor tiket pada nota penerimaan Anda.`;
          } else {
            reply = hasil.error;
          }
        } else {
          const ticket = serviceTickets.find((t) => t.ticket_code.toUpperCase() === ticketCode);
          if (ticket) {
            reply = `Ditemukan tiket [${ticket.ticket_code}] untuk unit ${ticket.device_model}. Status saat ini: ${ticket.repair_status.toUpperCase()}. Total biaya perbaikan: ${formatIDR(
              ticket.total_fee
            )}.`;
            actionLink = {
              label: "Buka Detail Pelacakan Linimasa",
              href: `/id/tracking?ticket=${ticket.ticket_code}`,
            };
          } else {
            reply = `Maaf, kode tiket ${ticketCode} tidak ditemukan di database Meja Servis At Cell. Mohon periksa kembali nomor tiket pada nota penerimaan Anda.`;
          }
        }
      } else if (lower.includes("servis") || lower.includes("service") || lower.includes("rusak") || lower.includes("ganti")) {
        reply = `Untuk layanan servis, kami menyediakan garansi pengerjaan resmi hingga 90 hari dengan suku cadang original. Anda juga bisa melacak progres reparasi secara real-time.`;
        actionLink = {
          label: "Halaman Cek Status Servis",
          href: "/id/tracking",
        };
      } else if (lower.includes("stok") || lower.includes("ready") || lower.includes("iphone") || lower.includes("samsung") || lower.includes("beli")) {
        // Seed rute awal bisa sengaja terpangkas. Daftar kosong di sini
        // berarti belum diambil, bukan berarti toko kosong, jadi
        // jawabannya dibuat generik tanpa angka.
        if (productsDeferred && inventoryUnits.length === 0) {
          reply = `Stok smartphone bergaransi resmi toko bisa dilihat lengkap di etalase ready stock kami, lengkap dengan verifikasi IMEI 15-digit.`;
        } else {
          const availableCount = inventoryUnits.filter((u) => u.status === "available").length;
          reply = `Saat ini tersedia ${availableCount} unit fisik smartphone bergaransi resmi toko yang siap Anda bawa pulang dengan verifikasi IMEI 15-digit.`;
        }
        actionLink = {
          label: "Buka Etalase Ready Stock",
          href: "/id/catalog",
        };
      } else if (lower.includes("tukar") || lower.includes("trade") || lower.includes("second") || lower.includes("bekas")) {
        reply = `Program Trade-In At Cell menerima tukar tambah dengan penilaian objektif berdasarkan grading fisik (layar, bodi, kamera, baterai). Taksiran harga langsung memotong pembayaran unit baru!`;
        actionLink = {
          label: "Simulasi Taksiran Trade-In",
          href: "/id/trade-in",
        };
      } else if (lower.includes("jam") || lower.includes("buka") || lower.includes("alamat") || lower.includes("lokasi")) {
        reply = `Toko kami berlokasi di ${storeSettings.address}. Jam buka: Senin-Jumat (${storeSettings.opening_hours.monday_friday}), Sabtu-Minggu (${storeSettings.opening_hours.saturday_sunday}).`;
      } else {
        reply = `Terima kasih telah menghubungi At Cell! Tim Sales & Teknisi kami siap membantu Anda. Untuk respon instan atau konsultasi langsung dengan staf toko, silakan gunakan tombol WhatsApp Business di tab samping.`;
      }

      const botMsg: ChatMessage = {
        id: `m-bot-${Date.now()}`,
        sender: "bot",
        text: reply,
        timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
        actionLink,
      };

      setMessages((prev) => [...prev, botMsg]);
      balasanPendingRef.current -= 1;
      if (balasanPendingRef.current <= 0) setIsTyping(false);
      })();
    }, 700);
  };

  const whatsappTemplates = [
    {
      title: "📦 Tanya Stok Smartphone",
      msg: "Halo At Cell, saya ingin menanyakan ketersediaan stok smartphone ready hari ini.",
    },
    {
      title: "🛠️ Konsultasi Reparasi Servis",
      msg: "Halo Teknisi At Cell, saya mau konsultasi perbaikan handphone saya yang sedang mengalami kendala.",
    },
    {
      title: "🔄 Pengajuan Tukar Tambah",
      msg: "Halo At Cell, saya ingin mengajukan trade-in smartphone lama saya dengan unit ready di toko.",
    },
    {
      title: "🧾 Cek Tiket Servis",
      msg: "Halo At Cell, saya ingin konfirmasi status pengerjaan tiket servis unit saya.",
    },
  ];

  const waNumber = cleanWaNumber(storeSettings.whatsapp_number);

  // Widget bantuan pelanggan: staf di dalam portal tidak butuh gelembung
  // chat yang melayang menutupi konten dan bilah simpan halaman portal.
  if (pathname?.startsWith("/portal")) return null;

  return (
    <div
      data-hide-on-login
      className="fixed bottom-5 right-5 z-50 flex flex-col items-end print:hidden"
    >
      {/* Expanded Chat Box */}
      {isOpen && (
        <div className="mb-3 w-[360px] sm:w-[390px] h-[520px] bg-card rounded-xl shadow-2xl border border-line flex flex-col overflow-hidden animate-in slide-in-from-bottom-5 duration-200">
          {/* Header */}
          <div className="bg-ink text-paper p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="relative">
                <Image
                  src="/brand/logo-icon.svg"
                  alt=""
                  width={40}
                  height={40}
                  className="h-10 w-10 rounded-xl"
                  unoptimized
                />
                <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-good border-2 border-ink" />
              </div>
              <div>
                <div className="font-bold text-sm text-paper flex items-center gap-1.5">
                  <span>At Cell Customer Care</span>
                  <Badge variant="success" className="text-[9px] py-0 px-1 font-mono">
                    ONLINE
                  </Badge>
                </div>
                <div className="text-[11px] text-paper/70">
                  Live Chat & WhatsApp Business Resmi
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Tutup bantuan"
              className="inline-flex h-11 w-11 items-center justify-center text-paper/70 hover:text-paper rounded-lg hover:bg-paper/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="grid grid-cols-2 border-b border-line bg-paper text-xs font-bold">
            <button
              onClick={() => setActiveTab("livechat")}
              className={`min-h-11 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === "livechat"
                  ? "border-accent text-ink bg-card"
                  : "border-transparent text-muted hover:text-ink"
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Live Chat At Cell</span>
            </button>
            <button
              onClick={() => setActiveTab("whatsapp")}
              className={`min-h-11 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === "whatsapp"
                  ? "border-wa text-ink bg-card"
                  : "border-transparent text-muted hover:text-ink"
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-wa inline-block" />
              <span>WhatsApp Business</span>
            </button>
          </div>

          {/* TAB 1: LIVE CHAT */}
          {activeTab === "livechat" && (
            <div className="flex-1 flex flex-col justify-between overflow-hidden bg-paper/50">
              {/* Messages Area */}
              <div className="flex-1 p-3.5 space-y-3 overflow-y-auto">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.sender === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed shadow-xs ${
                        msg.sender === "user"
                          ? "bg-accent text-white rounded-br-none"
                          : "bg-card text-ink border border-line rounded-bl-none"
                      }`}
                    >
                      {msg.text}

                      {msg.actionLink && (
                        <div className="mt-2.5 pt-2 border-t border-white/25">
                          <a
                            href={msg.actionLink.href}
                            className="inline-flex items-center gap-1 font-bold text-white hover:underline text-[11px]"
                          >
                            <span>{msg.actionLink.label}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] text-muted mt-1 px-1">
                      {msg.timestamp}
                    </span>
                  </div>
                ))}

                {isTyping && (
                  <div className="flex items-center gap-1.5 text-xs text-muted bg-card p-2.5 rounded-xl border border-line w-fit">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                    <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse [animation-delay:0.2s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse [animation-delay:0.4s]" />
                    <span className="text-[11px] font-medium ml-1">At Cell sedang mengetik...</span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Quick Prompt Chips */}
              <div className="p-2 border-t border-line bg-card flex gap-1.5 overflow-x-auto text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    handleSendMessage(`Cek status servis tiket ${TICKET_CODE_EXAMPLE}`)
                  }
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-ink transition-colors hover:bg-line"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" /> Cek Tiket Servis
                </button>
                <button
                  type="button"
                  onClick={() => handleSendMessage("Apakah ada stok iPhone ready?")}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-ink transition-colors hover:bg-line"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Cek Stok iPhone
                </button>
                <button
                  type="button"
                  onClick={() => handleSendMessage("Bagaimana cara tukar tambah smartphone lama?")}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full bg-paper px-2.5 py-1 text-ink transition-colors hover:bg-line"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Cara Tukar Tambah
                </button>
              </div>

              {/* Input Form */}
              <div className="p-2.5 border-t border-line bg-card">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="flex items-center gap-1.5"
                >
                  <Input
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    aria-label="Pesan untuk CS atau nomor tiket"
                    placeholder="Ketik pesan atau masukkan nomor tiket..."
                    className="h-9 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    aria-label="Kirim pesan"
                    className="h-11 w-11 p-0 shrink-0 bg-accent hover:bg-accent-deep"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 2: WHATSAPP BUSINESS */}
          {activeTab === "whatsapp" && (
            <div className="flex-1 p-4 overflow-y-auto bg-paper/50 space-y-4 text-xs">
              <div className="p-4 bg-card rounded-xl border border-line shadow-xs space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-wa/15 text-wa flex items-center justify-center font-bold">
                    WA
                  </div>
                  <div>
                    <h4 className="font-bold text-ink text-sm">Official WhatsApp Business</h4>
                    <div className="text-[11px] text-ink font-mono font-semibold">
                      +{waNumber} ({storeSettings.owner_name || "Admin At Cell"})
                    </div>
                  </div>
                </div>
                <p className="text-muted text-[11px] leading-relaxed">
                  Hubungi tim staf operasional kami secara langsung di WhatsApp untuk negosiasi trade-in, booking jadwal servis prioritas, atau pemesanan unit baru.
                </p>
              </div>

              <div className="space-y-2">
                <span className="font-bold text-ink block text-xs">
                  Pilih Topik Chat Cepat:
                </span>
                {whatsappTemplates.map((t, i) => (
                  <a
                    key={i}
                    href={`https://wa.me/${waNumber}?text=${encodeURIComponent(t.msg)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block p-3 bg-card rounded-xl border border-line hover:border-wa hover:bg-wa/5 transition-[border-color,background-color] duration-200 ease-out group"
                  >
                    <div className="font-bold text-ink group-hover:text-accent-deep flex items-center justify-between">
                      <span>{t.title}</span>
                      <ExternalLink className="w-3 h-3 text-muted group-hover:text-wa" />
                    </div>
                    <p className="text-[11px] text-muted mt-1 italic line-clamp-1">
                      &ldquo;{t.msg}&rdquo;
                    </p>
                  </a>
                ))}
              </div>

              <ButtonLink
                href={`https://wa.me/${waNumber}`}
                target="_blank"
                rel="noreferrer"
                variant="wa"
                className="w-full py-5 gap-2 shadow-md shadow-wa/20"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Buka Chat WhatsApp Kosong</span>
              </ButtonLink>
            </div>
          )}
        </div>
      )}

      {/* Floating Trigger Button */}
      <button
        type="button"
        aria-label={isOpen ? "Tutup bantuan" : "Buka chat CS"}
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((open) => !open);
          if (!isOpen) setUnreadCount(0);
        }}
        className="flex items-center gap-2.5 px-4 py-3 bg-accent hover:bg-accent-deep text-white rounded-full shadow-2xl transition-[background-color,transform] duration-200 ease-out active:scale-95 cursor-pointer font-bold text-xs"
      >
        <div className="relative">
          <MessageCircle className="w-5 h-5" />
          {unreadCount > 0 && !isOpen && (
            <span aria-hidden="true" className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 bg-warn text-paper rounded-full text-[9px] font-black flex items-center justify-center">
              1
            </span>
          )}
        </div>
        <span className="hidden sm:inline">
          {isOpen ? "Tutup Bantuan" : "Chat CS & WhatsApp"}
        </span>
      </button>
    </div>
  );
}
