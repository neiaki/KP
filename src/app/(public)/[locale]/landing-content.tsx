import React from "react";
import Image from "next/image";
import Link from "next/link";
import { Locale } from "@/lib/translations";
import type { InventoryUnit, Product, StoreSettings } from "@/types";
import { TicketTrackForm } from "@/components/public/ticket-track-form";
import { cleanWaNumber } from "@/lib/wa";
import {
  buildCardCatalog,
  toCardItemFromCatalog,
  shortIDR,
  listProductsWithoutUnits,
  sellableUnits,
  pickCuratedItems,
  limitOnePerBrand,
} from "@/lib/shop";
import { formatIDR } from "@/lib/utils";
import { noUnitSectionCopy } from "@/lib/catalogue-notify";
import {
  Wrench,
  ShieldCheck,
  ArrowRight,
  MapPin,
  MessageCircle,
  ArrowLeftRight,
  CreditCard,
  Store,
  BadgeCheck,
  ExternalLink,
  ReceiptText,
  ClipboardCheck,
} from "lucide-react";
import { ProductCard } from "@/components/public/product-card";
import { NotifyCard } from "@/components/public/notify-card";
import { Reveal } from "@/components/public/reveal";
import { ReviewsSectionLazy } from "@/components/public/reviews-section-lazy";
import { BrandPhotoFallback } from "@/components/public/photo-fallback";
import { StoreMap } from "@/components/public/store-map";
import { BrandMarquee } from "@/components/public/brand-marquee";
import { ButtonLink } from "@/components/button-link";

export function LandingContent({
  locale,
  imageUrls,
  storeSettings,
  products,
  inventoryUnits,
}: {
  locale: Locale;
  /** Peta path di product_images -> URL publik. Dikirim server component. */
  imageUrls: Record<string, string>;
  // Pengaturan toko, produk, dan unit dikirim server component dari
  // snapshot publik yang sama dengan seed layout. Beranda tidak punya
  // interaksi sendiri selain form lacak tiket (island client terpisah)
  // dan widget ulasan yang memang client.
  storeSettings: StoreSettings;
  products: Product[];
  inventoryUnits: InventoryUnit[];
}) {

  const availableInventory = sellableUnits(inventoryUnits);
  const waNumber = cleanWaNumber(storeSettings.whatsapp_number);
  const noUnitCopy = noUnitSectionCopy(locale);

  // Beranda menampilkan kurasi, bukan salinan katalog. Daftar lengkap
  // dengan filter tetap di halaman katalog; di sini hanya sampai empat
  // unit terpilih dari stok yang benar-benar ada, dihitung dari data live
  // yang sama dengan katalog.
  const cardCatalog = buildCardCatalog(products, inventoryUnits);
  const availableItems = availableInventory.map((u) =>
    toCardItemFromCatalog(u, cardCatalog)
  );
  const curatedItems = pickCuratedItems(availableItems, 4);
  const featuredItem = curatedItems[0];
  const brandCount = new Set(availableItems.map((i) => i.brand)).size;

  // Sama seperti katalog: produk tanpa unit tidak boleh hilang dari beranda.
  const newProducts = listProductsWithoutUnits(products, inventoryUnits);
  // Halaman utama membatasi kartu "Belum ada unit" jadi satu per merek (total
  // lima) supaya tidak menumpuk; model lengkapnya tetap ada di halaman katalog.
  const newProductsEtalase = limitOnePerBrand(newProducts);

  // Hero tidak lagi memakai carousel model masa depan. Unit unggulan di
  // hero diambil dari curatedItems di atas, jadi foto, harga, dan status
  // stoknya selalu milik unit yang benar-benar ada di toko hari ini.
  const secondPrices = availableInventory
    .filter((u) => u.condition === "second")
    .map((u) => u.selling_price);
  // Hanya harga unit second. Kalau tidak ada unit second, hero memakai copy
  // umum, bukan "Second mulai RpX" dengan harga unit baru.
  const cheapestSecond = secondPrices.length > 0 ? Math.min(...secondPrices) : 0;
  const storeAddress =
    storeSettings.address ||
    "Paku Jaya, Kec. Serpong Utara, Kota Tangerang Selatan, Banten 15220";

  const steps =
    locale === "en"
      ? [
          { icon: ReceiptText, verb: "Leave the phone at the counter", desc: "Tell us the issue, we record the initial condition, and you get a receipt code to track progress from your own phone." },
          { icon: ClipboardCheck, verb: "Approve the cost breakdown", desc: "Diagnosis results come first with sparepart and labor priced separately. Work starts only after you agree." },
          { icon: Wrench, verb: "We repair and test everything", desc: "Parts get replaced, then every function is tested one by one: touch screen, camera, signal, speaker, and charging." },
          { icon: ShieldCheck, verb: "Pick it up with warranty", desc: "Bring the receipt code at pickup. Workmanship warranty is 30 days, up to 90 days for stated sparepart replacements." },
        ]
      : [
          { icon: ReceiptText, verb: "Tinggalkan HP di konter", desc: "Ceritakan rusaknya, teknisi catat kondisi awal, dan Anda langsung dapat kode nota untuk melacak progres dari HP sendiri." },
          { icon: ClipboardCheck, verb: "Setujui rincian biaya", desc: "Hasil diagnosa diinfokan dulu dengan harga sparepart dan jasa ditulis terpisah. Dikerjakan hanya setelah Anda setuju." },
          { icon: Wrench, verb: "Kami kerjakan dan tes semua", desc: "Komponen diganti, lalu semua fungsi dites satu per satu: layar sentuh, kamera, sinyal, speaker, dan charging." },
          { icon: ShieldCheck, verb: "Ambil unit bergaransi", desc: "Bawa kode nota saat pengambilan. Garansi pengerjaan 30 hari, sampai 90 hari untuk ganti sparepart tertentu." },
        ];

  const reasons =
    locale === "en"
      ? [
          {
            icon: BadgeCheck,
            title: "IMEI written on the receipt",
            desc: "The unit you pay for is the one you take home. Check it anytime.",
            photo: "products/iphone-13-2.jpg",
            photoAlt: "Second-hand iPhone unit ready to check at the counter",
            wide: true,
            href: `/${locale}/catalog`,
            linkLabel: "See live stock",
          },
          {
            icon: ShieldCheck,
            title: "Clear store warranty",
            desc: "If a defect shows up, come back to the counter and we handle it. The period is printed on the receipt.",
            tint: true,
            wide: false,
            href: `/${locale}/warranty`,
            linkLabel: "Read warranty terms",
          },
          {
            icon: CreditCard,
            title: "Installments and trade-in",
            desc: "0% up to 12 months, or cut the price with your old phone.",
            photo: "products/a55-1.jpg",
            photoAlt: "Samsung Galaxy A55 unit in the shop display",
            wide: false,
            href: `/${locale}/trade-in`,
            linkLabel: "Estimate trade-in",
          },
          {
            icon: Store,
            title: "Buy and service in one place",
            desc: "The counter that sells your phone also repairs it. Unit history is recorded.",
            photo: "products/vivo-v30-2.jpg",
            photoAlt: "Two Vivo V30 units on the display table",
            wide: true,
            href: `/${locale}/tracking`,
            linkLabel: "Track a repair",
          },
        ]
      : [
          {
            icon: BadgeCheck,
            title: "IMEI ditulis di nota",
            desc: "Nomor unit yang Anda bayar sama dengan yang dibawa pulang. Cocokkan kapan pun.",
            photo: "products/iphone-13-2.jpg",
            photoAlt: "Unit iPhone second yang siap dicek di konter",
            wide: true,
            href: `/${locale}/catalog`,
            linkLabel: "Lihat stok live",
          },
          {
            icon: ShieldCheck,
            title: "Garansi toko yang jelas",
            desc: "Ada masalah bawaan, kembali ke konter dan kami urus. Masanya tercetak di nota.",
            tint: true,
            wide: false,
            href: `/${locale}/warranty`,
            linkLabel: "Baca ketentuan garansi",
          },
          {
            icon: CreditCard,
            title: "Cicilan dan tukar tambah",
            desc: "0% sampai 12 bulan, atau potong harga pakai HP lama.",
            photo: "products/a55-1.jpg",
            photoAlt: "Unit Samsung Galaxy A55 di etalase toko",
            wide: false,
            href: `/${locale}/trade-in`,
            linkLabel: "Hitung tukar tambah",
          },
          {
            icon: Store,
            title: "Beli dan servis satu tempat",
            desc: "Konter yang menjual HP Anda juga yang merawatnya. Riwayat unit tercatat.",
            photo: "products/vivo-v30-2.jpg",
            photoAlt: "Dua unit Vivo V30 di meja display",
            wide: true,
            href: `/${locale}/tracking`,
            linkLabel: "Lacak servis",
          },
        ];

  return (
    <div className="bg-paper pb-16">
      {/* HERO: teks di kiri, panel stok nyata di kanan. Tanpa eyebrow dan
          tanpa carousel model masa depan: foto, harga, dan IMEI di panel
          kanan adalah unit tersedia pertama dari data yang sama dengan
          katalog. */}
      <section className="relative overflow-hidden">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 pb-14 pt-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:pt-20">
          <div className="lg:col-span-6">
            <h1
              className="rise max-w-xl text-4xl font-extrabold leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-6xl"
              style={{ animationDelay: "80ms" }}
            >
              {locale === "en"
                ? "Second-hand phones you can check yourself at the counter."
                : "HP second yang kondisinya bisa kamu cek sendiri di konter."}
            </h1>
            <p className="rise mt-6 max-w-md text-lg leading-relaxed text-muted" style={{ animationDelay: "160ms" }}>
              {cheapestSecond > 0
                ? locale === "en"
                  ? `Second from ${shortIDR(cheapestSecond)}. IMEI on the receipt, plus store warranty.`
                  : `Second mulai ${shortIDR(cheapestSecond)}. IMEI tertulis di nota, plus garansi toko.`
                : locale === "en"
                  ? "New and second phones with IMEI on the receipt, plus store warranty."
                  : "HP baru dan second dengan IMEI di nota, plus garansi toko."}
            </p>
            <div className="rise mt-8 flex flex-wrap gap-4" style={{ animationDelay: "240ms" }}>
              <ButtonLink
                href="#pilihan"
                size="lg"
                className="bg-ink px-8 py-4 text-base font-bold text-paper hover:opacity-90"
              >
                {locale === "en" ? "See today's picks" : "Lihat pilihan hari ini"}
              </ButtonLink>
              <ButtonLink
                href={`/${locale}/trade-in`}
                size="lg"
                variant="outline"
                className="px-8 py-4 text-base font-bold"
              >
                <ArrowLeftRight className="h-4 w-4" />
                {locale === "en" ? "Trade in" : "Tukar tambah"}
              </ButtonLink>
            </div>
            <div className="rise mt-10 flex flex-wrap gap-8 border-t border-dashed border-line pt-5" style={{ animationDelay: "300ms" }}>
              <div>
                <p className="text-xl font-extrabold text-ink">{availableInventory.length}</p>
                <p className="text-xs text-muted">
                  {locale === "en" ? "units ready today" : "unit ready hari ini"}
                </p>
              </div>
              {brandCount > 0 && (
                <div>
                  <p className="text-xl font-extrabold text-ink">{brandCount}</p>
                  <p className="text-xs text-muted">
                    {locale === "en" ? "brands on the shelf" : "merek di rak"}
                  </p>
                </div>
              )}
              <div>
                <p className="text-lg font-extrabold text-ink">
                  {locale === "en" ? "Store warranty" : "Garansi toko"}
                </p>
                <p className="text-xs text-muted">
                  {locale === "en" ? "stated on the receipt" : "tertulis di nota"}
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            {featuredItem ? (
              <div className="rise rounded-xl border border-dashed border-line bg-card p-5 shadow-[0_8px_24px_rgba(16,24,40,0.08)]" style={{ animationDelay: "200ms" }}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-extrabold text-ink">
                    {locale === "en" ? "Ready at the counter today" : "Ready di konter hari ini"}
                  </h2>
                  <span className="stamp-imei">
                    <BadgeCheck className="h-3.5 w-3.5" />
                    IMEI ****{featuredItem.imeiTail}
                  </span>
                </div>
                <div className="relative mt-4 aspect-[16/10] overflow-hidden rounded-lg bg-paper">
                  {featuredItem.images[0] ? (
                    <Image
                      src={featuredItem.images[0]}
                      alt={`${featuredItem.brand} ${featuredItem.modelName} ${locale === "en" ? "on display at At Cell" : "di etalase At Cell"}`}
                      fill
                      priority
                      sizes="(max-width: 1024px) 100vw, 50vw"
                      className="object-cover"
                    />
                  ) : (
                    <BrandPhotoFallback brand={featuredItem.brand} locale={locale} />
                  )}
                </div>
                <p className="mt-2 text-xs text-muted">
                  {featuredItem.secondPhoto
                    ? locale === "en"
                      ? "Photo of a second-hand unit from the shop shelf"
                      : "Foto unit second dari rak toko"
                    : locale === "en"
                      ? "Catalog photo of this model"
                      : "Foto katalog model ini"}
                </p>
                <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-lg font-extrabold text-ink">
                      {featuredItem.brand} {featuredItem.modelName}
                    </p>
                    <p className="text-xs text-muted">
                      {featuredItem.condition === "new"
                        ? locale === "en" ? "New, sealed" : "Baru, segel"
                        : locale === "en" ? "Second, checked at the counter" : "Second, sudah dicek di konter"}
                    </p>
                  </div>
                  <p className="text-2xl font-extrabold tracking-tight text-ink">
                    {formatIDR(featuredItem.price)}
                  </p>
                </div>
                <ButtonLink
                  href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                    locale === "en"
                      ? `Hello At Cell, I want to ask about stock for ${featuredItem.brand} ${featuredItem.modelName} at ${formatIDR(featuredItem.price)}. Is it still available?`
                      : `Halo At Cell, saya mau tanya stok ${featuredItem.brand} ${featuredItem.modelName} seharga ${formatIDR(featuredItem.price)}. Masih ada?`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  variant="wa"
                  className="mt-4 w-full sm:w-auto"
                >
                  <MessageCircle className="h-4 w-4" />
                  {locale === "en" ? "Ask about this unit" : "Tanya unit ini"}
                </ButtonLink>
                {curatedItems.length > 1 && (
                  <ul className="mt-5 divide-y divide-line border-t border-line">
                    {curatedItems.slice(1).map((item) => (
                      <li key={item.unitId} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">
                            {item.brand} {item.modelName}
                          </p>
                          <p className="text-xs text-muted">
                            {item.condition === "new"
                              ? locale === "en" ? "New, sealed" : "Baru, segel"
                              : locale === "en" ? "Second, checked at the counter" : "Second, sudah dicek di konter"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <p className="font-mono text-sm font-bold text-ink">
                            {formatIDR(item.price)}
                          </p>
                          <a
                            href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                              locale === "en"
                                ? `Hello At Cell, I want to ask about stock for ${item.brand} ${item.modelName} at ${formatIDR(item.price)}. Is it still available?`
                                : `Halo At Cell, saya mau tanya stok ${item.brand} ${item.modelName} seharga ${formatIDR(item.price)}. Masih ada?`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={
                              locale === "en"
                                ? `Ask about ${item.brand} ${item.modelName} on WhatsApp`
                                : `Tanya ${item.brand} ${item.modelName} via WhatsApp`
                            }
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-wa-deep text-white transition-[filter,transform] duration-200 ease-out hover:brightness-95 motion-safe:active:scale-[0.98]"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="rise rounded-xl border border-dashed border-line bg-card p-6" style={{ animationDelay: "200ms" }}>
                <p className="text-sm font-extrabold text-ink">
                  {locale === "en" ? "No ready units right now" : "Belum ada unit ready hari ini"}
                </p>
                <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">
                  {locale === "en"
                    ? "Ask on WhatsApp. New stock arrives often, and trade-ins land on the shelf after checking."
                    : "Tanya lewat WhatsApp. Stok baru sering masuk, dan unit tukar tambah naik ke etalase setelah dicek."}
                </p>
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted">
              {locale === "en"
                ? "Prices and stock are counted from units in the shop when this page opens. Confirm on WhatsApp before coming in."
                : "Harga dan stok dihitung dari unit yang ada di toko saat halaman dibuka. Konfirmasi lewat WhatsApp sebelum datang."}
            </p>
          </div>
        </div>
      </section>

      <BrandMarquee locale={locale} />

      {/* PILIHAN HARI INI: kurasi beranda, bukan duplikat katalog. Filter,
          pencarian, dan urutan tetap hanya ada di halaman katalog. */}
      <section id="pilihan" className="mx-auto max-w-7xl scroll-mt-24 px-4 pt-12 sm:px-6 lg:px-8">
        <Reveal>
          <h2 className="max-w-xl text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            {locale === "en" ? "Today's picks" : "Pilihan hari ini"}
          </h2>
          <p className="mt-2 max-w-xl text-sm text-muted">
            {availableInventory.length} {locale === "en" ? "units in store, price includes store warranty" : "unit ada di toko, harga termasuk garansi toko"}
          </p>
        </Reveal>

        {/* Satu momen koreografi di halaman ini: kartu pilihan masuk
            berurutan 90ms per kartu saat grid pertama terlihat. Reveal
            hanya memutar transform + opacity, jadi tinggi grid tidak
            berubah dan CLS tetap nol. */}
        {curatedItems.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-line bg-card px-4 py-14 text-center">
            <p className="text-sm font-bold text-ink">
              {locale === "en" ? "No ready units right now" : "Belum ada unit ready hari ini"}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
              {locale === "en"
                ? "Ask on WhatsApp. New stock arrives often."
                : "Tanya via WhatsApp. Stok baru sering masuk."}
            </p>
            <a
              href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                locale === "en"
                  ? "Hello At Cell, I am looking for a phone. What is ready right now?"
                  : "Halo At Cell, saya cari HP. Apa yang ready sekarang?"
              )}`}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-wa-deep px-5 text-xs font-bold text-white transition-[filter,transform] duration-200 ease-out hover:brightness-95 motion-safe:active:scale-[0.98]"
            >
              <MessageCircle className="h-4 w-4" /> {locale === "en" ? "Ask about stock on WA" : "Tanya stok via WA"}
            </a>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {curatedItems.map((item, i) => (
              <Reveal key={item.unitId} delay={i * 90} className="h-full">
                <ProductCard item={item} locale={locale} waNumber={waNumber} />
              </Reveal>
            ))}
          </div>
        )}
        {newProducts.length > 0 && (
          <div className="mt-8">
            <h3 className="max-w-xl text-xl font-extrabold tracking-tight text-ink">
              {noUnitCopy.heading}
            </h3>
            <p className="mt-1 max-w-xl text-[13px] text-muted">
              {noUnitCopy.intro}
            </p>
            <p className="mt-1 max-w-xl text-[13px] text-muted">
              {noUnitCopy.requestNote}
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {newProductsEtalase.map((p, i) => (
                <Reveal key={p.id} delay={i * 70} className="h-full">
                  <NotifyCard
                    product={p}
                    locale={locale}
                    waNumber={waNumber}
                    copy={noUnitCopy}
                    alasan="never_had_unit"
                    headingLevel="h4"
                  />
                </Reveal>
              ))}
            </div>
          </div>
        )}
        <div className="mt-5">
          <Link
            href={`/${locale}/catalog`}
            className="group inline-flex items-center gap-1 text-sm font-bold text-accent-deep underline-offset-4 hover:underline"
          >
            {locale === "en" ? "Open the full catalog" : "Buka katalog lengkap"}
            <ArrowRight className="h-4 w-4 transition-transform motion-safe:group-hover:translate-x-0.5" />
          </Link>
        </div>
      </section>

      {/* SERVIS */}
      <section id="servis" className="mx-auto max-w-7xl scroll-mt-24 px-4 pt-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-line bg-card p-6 sm:p-8 lg:col-span-5">
            <Reveal>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink">
                {locale === "en" ? "Cracked screen? Dead phone?" : "Layar pecah? HP mati total?"}
              </h2>
            </Reveal>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">
              {locale === "en"
                ? "Bring it to the counter. We check it first and quote the cost before any work starts."
                : "Bawa ke konter. Kami cek dulu dan kasih tahu biayanya sebelum dikerjakan."}
            </p>
            <TicketTrackForm locale={locale} />
            <Link
              href={`/${locale}/warranty`}
              className="mt-4 inline-flex items-center gap-1 text-[13px] font-bold text-accent-deep hover:underline"
            >
              <ShieldCheck className="h-4 w-4" />
              {locale === "en"
                ? "Service warranty 30 to 90 days, read the terms"
                : "Garansi servis 30 sampai 90 hari, baca ketentuannya"}
            </Link>
          </div>
          <div className="lg:col-span-7">
            <ul className="divide-y divide-line rounded-xl border border-line bg-card px-6 sm:px-8">
              {steps.map((s) => (
                <li key={s.verb} className="flex items-start gap-4 py-5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft">
                    <s.icon className="h-3.5 w-3.5 text-accent-deep" />
                  </span>
                  <div>
                    <p className="text-[15px] font-extrabold text-ink">{s.verb}</p>
                    <p className="mt-0.5 text-[13px] text-muted">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* KENAPA AT CELL: bento asimetris 2+1 / 1+2 */}
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
        <Reveal>
          <h2 className="max-w-xl text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            {locale === "en" ? "Why people shop here" : "Kenapa belanja di At Cell"}
          </h2>
        </Reveal>
        <ul className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {reasons.map((f) => (
            <li
              key={f.title}
              className={`group overflow-hidden rounded-xl border border-line transition-[border-color,box-shadow] duration-300 ease-out hover:border-accent hover:shadow-[0_12px_32px_rgba(16,24,40,0.08)] focus-within:border-accent dark:hover:shadow-[0_12px_32px_rgba(0,0,0,0.45)] ${
                "tint" in f && f.tint ? "bg-accent-soft" : "bg-card"
              } ${"wide" in f && f.wide ? "lg:col-span-2" : ""}`}
            >
              {"photo" in f && f.photo ? (
                <div className={`flex h-full flex-col ${"wide" in f && f.wide ? "sm:grid sm:grid-cols-5 sm:flex-row" : ""}`}>
                  <div
                    className={`relative overflow-hidden bg-paper aspect-[4/3] ${
                      "wide" in f && f.wide ? "sm:col-span-2 sm:aspect-auto sm:min-h-56" : ""
                    }`}
                  >
                    <Image
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      src={imageUrls[f.photo] ?? `/${f.photo}`}
                      alt={f.photoAlt}
                      // Rasio 4/3 di sini yang memberi tinggi ke wrapper, bukan
                      // ke gambar: anak yang position absolute tidak
                      // berkontribusi ke layout induknya, jadi aspect-ratio di
                      // gambar tidak akan membuat wrapper ini punya tinggi
                      // dan kartu non-wide akan runtuh jadi 0 px.
                      className={`w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.04] ${
                        "wide" in f && f.wide ? "sm:absolute sm:inset-0 sm:h-full" : ""
                      }`}
                    />
                  </div>
                  <div className={`flex flex-1 items-start gap-4 p-5 sm:p-6 ${"wide" in f && f.wide ? "sm:col-span-3" : ""}`}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent-soft">
                      <f.icon className="h-5 w-5 text-accent-deep" strokeWidth={1.75} />
                    </span>
                    <div>
                      <p className="text-[15px] font-extrabold text-ink">{f.title}</p>
                      <p className="mt-0.5 max-w-md text-[13px] leading-relaxed text-muted">{f.desc}</p>
                      <Link
                        href={f.href}
                        className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-bold text-accent-deep hover:underline"
                      >
                        {f.linkLabel}
                        <ArrowRight className="h-3.5 w-3.5 transition-transform motion-safe:group-hover:translate-x-0.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex h-full items-start gap-4 p-5 sm:p-6">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-card">
                    <f.icon className="h-5 w-5 text-accent-deep" strokeWidth={1.75} />
                  </span>
                  <div>
                    <p className="text-[15px] font-extrabold text-ink">{f.title}</p>
                    <p className="mt-0.5 max-w-md text-[13px] leading-relaxed text-muted">{f.desc}</p>
                    <Link
                      href={f.href}
                      className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-bold text-accent-deep hover:underline"
                    >
                      {f.linkLabel}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform motion-safe:group-hover:translate-x-0.5" />
                    </Link>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div id="ulasan" className="scroll-mt-24">
        <ReviewsSectionLazy
          locale={locale}
          mapsUrl={storeSettings.maps_url || "https://maps.app.goo.gl/8Qbpvqs6FwihDrk7A"}
        />
      </div>


      {/* TOKO */}
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <Reveal>
              <h2 className="text-2xl font-extrabold tracking-tight text-ink">
                At Cell Serpong Utara
              </h2>
            </Reveal>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{storeAddress}</p>
            <div className="mt-4 space-y-2 text-[13px]">
              <p className="flex items-center gap-2 text-muted">
                <MapPin className="h-4 w-4 shrink-0 text-accent" />
                <a
                  href={storeSettings.maps_url || "https://maps.app.goo.gl/8Qbpvqs6FwihDrk7A"}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-accent-deep hover:underline"
                >
                  {locale === "en" ? "Directions to the store" : "Rute ke toko"} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </p>
              <p className="text-muted">
                {locale === "en" ? "Mon-Fri" : "Senin-Jumat"}{" "}
                <span className="font-bold text-ink">{storeSettings.opening_hours.monday_friday}</span>
              </p>
              <p className="text-muted">
                {locale === "en" ? "Sat-Sun" : "Sabtu-Minggu"}{" "}
                <span className="font-bold text-ink">{storeSettings.opening_hours.saturday_sunday}</span>
              </p>
              <p className="font-mono text-muted">
                WA <span className="font-bold text-ink">{storeSettings.whatsapp_number}</span>
              </p>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <ButtonLink
                href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                  locale === "en"
                    ? "Hello At Cell, I want to ask about phone stock."
                    : "Halo At Cell, saya mau tanya stok HP."
                )}`}
                target="_blank"
                rel="noreferrer"
                variant="wa"
              >
                <MessageCircle className="h-4 w-4" />
                Chat WhatsApp
              </ButtonLink>
            </div>
          </div>
          <div className="overflow-hidden rounded-xl border border-line lg:col-span-7">
            <StoreMap
              title={locale === "en" ? "At Cell store location" : "Lokasi toko At Cell"}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
