"use client";

import React from "react";
import { MessageCircle } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { useStore } from "@/context/store-context";
import { cleanWaNumber } from "@/lib/wa";

/*
 * Tombol WhatsApp sebagai island kecil untuk halaman info.
 *
 * Halaman syarat, pembayaran, pengiriman, dan garansi sekarang Server
 * Component supaya teksnya tidak ikut chunk client. Satu-satunya alasan
 * halaman itu dulu "use client" adalah nomor WhatsApp toko yang dibaca dari
 * store. Nomor itu tetap harus datang dari store, karena di mode demo
 * nilainya hidup di localStorage dan di mode live bisa berubah dari portal
 * tanpa rebuild. Jadi hanya tombol inilah yang client, sisanya server.
 * Pesan dan label diteruskan dari server component sebagai string biasa.
 */
export function WaCta({
  message,
  label,
  className,
  withIcon = true,
  size,
  variant = "wa",
}: {
  message: string;
  label: string;
  className?: string;
  withIcon?: boolean;
  size?: "default" | "sm" | "lg";
  variant?: "wa" | "outline";
}) {
  const { storeSettings } = useStore();
  const cleanWa = cleanWaNumber(storeSettings.whatsapp_number);

  return (
    <ButtonLink
      href={`https://wa.me/${cleanWa}?text=${encodeURIComponent(message)}`}
      target="_blank"
      rel="noreferrer"
      variant={variant}
      size={size}
      className={className}
    >
      {withIcon && <MessageCircle className="h-4 w-4" />}
      {label}
    </ButtonLink>
  );
}
