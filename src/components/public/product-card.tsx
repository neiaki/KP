import React from "react";
import Image from "next/image";
import Link from "next/link";
import { formatIDR } from "@/lib/utils";
import { MessageCircle, ArrowLeftRight, Check, BadgeCheck, CreditCard, Flame, ShieldCheck } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { BrandLogo } from "@/components/public/brand-mark";
import { BrandPhotoFallback } from "@/components/public/photo-fallback";
import { Locale } from "@/lib/translations";
import type { UnitTag } from "@/types";

export interface ProductCardItem {
  unitId: number;
  brand: string;
  modelName: string;
  specs: string;
  images: string[];
  condition: string;
  price: number;
  newPrice?: number;
  monthly: number;
  imeiTail: string;
  created_at: string;
  tag?: UnitTag;
  // Diisi toCardItem di src/lib/shop.ts: foto unit second memakai
  // second_images, bukan foto resmi model. Opsional supaya pemanggil lama
  // yang menyusun item sendiri tidak ikut berubah.
  secondPhoto?: boolean;
  // Unit contoh (demo): kartu wajib berlabel Contoh supaya data dummy
  // tidak terbaca sebagai stok asli. Di jalur live unit demo sudah
  // disaring server (v_public_inventory), jadi field ini terutama
  // menjaga mode demo lokal dan jalur mana pun yang menampilkan unit
  // demo di etalase. Opsional supaya pemanggil lama tidak berubah.
  isDemo?: boolean;
}

/*
 * Kartu produk versi tenang.
 *
 * Versi sebelumnya menumpuk sinyal yang bersaing di satu kartu: carousel
 * dengan panah dan dots di atas foto, autoplay saat hover, stempel tag,
 * harga coret, cicilan, dan dua tombol setara. Sekarang foto tampil sekali
 * tanpa tindihan apa pun, keterangan soal foto berada di bawah gambar,
 * harga menjadi elemen terbesar, WhatsApp adalah satu CTA utama, dan tukar
 * tambah turun menjadi tautan teks. Detail lengkap tetap di katalog dan di
 * chat WhatsApp, bukan di kartu.
 */
export function ProductCard({
  item,
  locale,
  waNumber,
  sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw",
}: {
  item: ProductCardItem;
  locale: Locale;
  waNumber: string;
  // Lebar slot kartu di pemanggil: beranda 4 kolom (25vw), katalog 3 kolom
  // (33vw). Tanpa ini browser katalog menerima turunan lebih kecil dari
  // slotnya dan menampilkannya kurang tajam.
  sizes?: string;
}) {
  const isNew = item.condition === "new";
  const gallery = item.images.length > 0 ? item.images : [];
  const photo = gallery[0];

  // h-full: di beranda kartu duduk di dalam Reveal (item grid), jadi
  // kartu harus mengisi tinggi wrapper supaya satu baris sama tinggi.
  // Di katalog kartu adalah item grid langsung, h-full tidak mengubah
  // apa pun karena grid meregangkannya juga.
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-card transition-[transform,box-shadow,border-color] duration-300 ease-out hover:border-accent hover:shadow-[0_12px_32px_rgba(16,24,40,0.10)] focus-within:border-accent motion-safe:hover:-translate-y-1 dark:hover:shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
      <div className="relative aspect-[4/3] overflow-hidden bg-paper">
        {photo ? (
          // Foto produk adalah gambar dengan byte terbesar di situs ini,
          // jadi ini yang paling diuntungkan optimizer: browser menerima
          // turunan sesuai lebar layar, bukan file asli apa adanya. src
          // bisa berupa path lokal (/products/...) atau URL absolut dari
          // Supabase Storage, keduanya didukung remotePatterns.
          <Image
            src={photo}
            alt={`${item.brand} ${item.modelName} ${locale === "en" ? "on display at At Cell" : "di etalase At Cell"}`}
            fill
            sizes={sizes}
            className="object-cover"
          />
        ) : (
          <BrandPhotoFallback brand={item.brand} locale={locale} />
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        {/* Badge sejajar di baris merek tepat di bawah foto: foto produk
            tidak pernah ditindih badge, dan keterangan foto unit second
            tetap di bawah baris ini. */}
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
            <BrandLogo brand={item.brand} active={false} />
            {item.brand}
          </p>
          {item.isDemo ? (
            <p className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white">
              {locale === "en" ? "Example" : "Contoh"}
            </p>
          ) : item.tag ? (
            <p
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white ${
                item.tag === "bestseller" ? "bg-accent" : "bg-bad"
              }`}
            >
              {item.tag === "bestseller" && <Flame className="h-3 w-3" />}
              {item.tag === "bestseller"
                ? locale === "en"
                  ? "Best seller"
                  : "Terlaris"
                : locale === "en"
                  ? "Last unit"
                  : "Sisa 1"}
            </p>
          ) : null}
        </div>
        <h3 className="mt-0.5 text-[15px] font-extrabold leading-snug text-ink">
          {item.brand} {item.modelName}
        </h3>
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">
          {item.specs}
        </p>
        <p className="mt-1.5 text-xs font-semibold text-muted">
          {isNew ? (locale === "en" ? "New, sealed" : "Baru, segel") : (locale === "en" ? "Second, checked at the counter" : "Second, sudah dicek di konter")}
        </p>
        {item.secondPhoto && (
          <p className="mt-1 text-[11px] text-muted">
            {locale === "en" ? "Photo of a second-hand unit from the shop shelf" : "Foto unit second dari rak toko"}
          </p>
        )}
        <Link
          href={`/${locale}/warranty`}
          className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-accent-deep hover:underline"
        >
          <ShieldCheck className="h-3 w-3 shrink-0" />
          {isNew
            ? locale === "en" ? "Store warranty 12 months" : "Garansi toko 12 bulan"
            : locale === "en" ? "Store warranty 30 days, 7-day unit exchange" : "Garansi toko 30 hari, tukar unit 7 hari pertama"}
        </Link>

        <div className="mt-2.5">
          <span className="stamp-imei">
            <BadgeCheck className="h-3.5 w-3.5" />
            {item.isDemo
              ? item.imeiTail
                ? locale === "en"
                  ? `Example IMEI ****${item.imeiTail}`
                  : `IMEI contoh ****${item.imeiTail}`
                : locale === "en" ? "Example IMEI" : "IMEI contoh"
              : item.imeiTail
                ? `IMEI ****${item.imeiTail}`
                : locale === "en" ? "Official IMEI" : "IMEI resmi"}
          </span>
        </div>

        <div className="mt-3 border-t border-line pt-3">
          {!isNew && item.newPrice ? (
            <p className="text-[11px] text-muted">
              {locale === "en" ? "New price" : "Barunya"}{" "}
              <span className="price-was font-semibold">{formatIDR(item.newPrice)}</span>
            </p>
          ) : null}
          <p className="text-[22px] font-extrabold tracking-tight text-ink">
            {formatIDR(item.price)}
          </p>
          <Link
            href={`/${locale}/payment`}
            className="mt-0.5 inline-flex min-h-11 items-center gap-1 text-[11px] font-semibold text-muted hover:text-accent-deep hover:underline"
          >
            <CreditCard className="h-3 w-3 shrink-0" />
            {locale === "en"
              ? "0% installments up to 12 months for eligible cards"
              : "Cicilan 0% sampai 12 bulan untuk kartu yang memenuhi syarat"}
          </Link>
          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold text-good">
            <Check className="h-3.5 w-3.5" />
            {locale === "en" ? "In store now" : "Ada di toko"}
          </p>
        </div>

        <div className="mt-3">
          <ButtonLink
            href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
              locale === "en"
                ? `Hello At Cell, I want to ask about stock for ${item.brand} ${item.modelName} (${item.condition}) at ${formatIDR(item.price)}${item.imeiTail ? ` (IMEI ****${item.imeiTail})` : ""}. Is it still available?`
                : `Halo At Cell, saya mau tanya stok ${item.brand} ${item.modelName} (${item.condition}) seharga ${formatIDR(item.price)}${item.imeiTail ? ` (IMEI ****${item.imeiTail})` : ""}. Masih ada?`
            )}`}
            target="_blank"
            rel="noreferrer"
            size="sm"
            variant="wa"
            className="min-h-11 w-full sm:min-h-10"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            {locale === "en" ? "Ask about stock" : "Tanya stok"}
          </ButtonLink>
          <p className="mt-1 text-center">
            <Link
              // ?unit= membawa unit etalase yang sedang dilihat ke halaman
              // trade-in. Tanpa itu, isi pengajuan yang dikirim ke WhatsApp
              // hanya menyebut HP lama milik pelanggan, jadi counter tidak
              // pernah tahu produk mana yang ditanyakan.
              href={`/${locale}/trade-in?unit=${item.unitId}`}
              className="inline-flex min-h-11 items-center gap-1.5 py-1 text-[13px] font-bold text-accent-deep hover:underline"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              {locale === "en" ? "Trade in your old phone" : "Tukar tambah dengan HP lama"}
            </Link>
          </p>
        </div>
      </div>
    </article>
  );
}
