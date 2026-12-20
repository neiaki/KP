"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Locale } from "@/lib/translations";
import { TICKET_CODE_EXAMPLE } from "@/lib/ticket-code";

/*
 * Form lacak servis di beranda sebagai island client.
 *
 * Beranda sekarang Server Component; form ini satu-satunya bagian yang
 * butuh state browser dan navigasi client. Kode tiket diteruskan ke
 * halaman tracking lewat query ticket, sama seperti sebelumnya.
 */
export function TicketTrackForm({ locale }: { locale: Locale }) {
  const router = useRouter();
  const [ticketQuery, setTicketQuery] = useState("");

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketQuery.trim()) return;
    router.push(`/${locale}/tracking?ticket=${encodeURIComponent(ticketQuery.trim())}`);
  };

  return (
    <form onSubmit={handleTrackSubmit} className="mt-5 flex flex-col gap-2">
      <label htmlFor="hero-ticket" className="text-xs font-bold text-ink">
        {locale === "en" ? "Receipt code" : "Kode nota servis"}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="hero-ticket"
          value={ticketQuery}
          onChange={(e) => setTicketQuery(e.target.value)}
          placeholder={TICKET_CODE_EXAMPLE}
          className="min-h-11 flex-1 font-mono text-xs uppercase placeholder:text-muted"
        />
        <Button type="submit" className="min-h-11 shrink-0">
          {locale === "en" ? "Track" : "Lacak"}
        </Button>
      </div>
    </form>
  );
}
