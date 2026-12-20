"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/context/store-context";
import { Locale } from "@/lib/translations";
import { cleanWaNumber } from "@/lib/wa";
import { MessageCircle, Smartphone } from "lucide-react";
import { ProductCard } from "@/components/public/product-card";
import { NotifyCard } from "@/components/public/notify-card";
import { StockFilter } from "@/components/public/stock-filter";
import {
  buildCardCatalog,
  toCardItemFromCatalog,
  filterItems,
  sortItems,
  listProductsWithoutUnits,
  listSoldOutProducts,
  filterProducts,
  sellableUnits,
  brandFromUrl,
  type SortOrder,
} from "@/lib/shop";
import { noUnitSectionCopy, soldOutSectionCopy } from "@/lib/catalogue-notify";

// Kartu dibungkus memo di titik impor katalog saja. Item kartu berasal
// dari daftar dasar yang sudah dimemo per snapshot data dan hanya
// disalin array-nya oleh filter dan urut, jadi referensi item stabil
// antar ketikan. Tanpa memo, setiap ketikan pencarian membangun ulang
// seluruh badan kartu padahal himpunan hasilnya sering tidak berubah.
// Definisi komponen sendiri tidak diubah karena landing memakainya
// dari server component.
const MemoProductCard = React.memo(ProductCard);
const MemoNotifyCard = React.memo(NotifyCard);

export function CatalogContent({ locale }: { locale: Locale }) {
  const { products, inventoryUnits, storeSettings, isHydrating } = useStore();
  const searchParams = useSearchParams();
  const router = useRouter();
  const cleanWa = cleanWaNumber(storeSettings.whatsapp_number);

  // Nilai dari URL tidak dipercaya begitu saja. `brand` hanya diterima kalau
  // merek itu benar-benar ada, `sort` hanya menerima nilai yang memang
  // ditawarkan StockFilter, dan `cond` sama. Tanpa penyaringan ini, URL yang diedit
  // tangan bisa membuat etalase tampak rusak padahal server-nya sehat.

  /*
   * Query string adalah satu-satunya sumber kebenaran filter.
   *
   * Dulu keempat filter disimpan di `useState` yang diinisialisasi sekali dari
   * `useSearchParams`, lalu satu efek menulis state itu balik ke URL. Arah
   * URL ke state tidak pernah ada, dan `useState` tidak pernah membaca ulang
   * `searchParams` setelah render pertama. Navigasi klien yang hanya mengganti
   * query string, seperti tautan katalog di navbar yang menuju
   * `/id/catalog`, karena itu hanya mengubah URL: address bar menulis
   * `/id/catalog` tanpa filter sementara etalase tetap menampilkan hanya
   * Apple. Alamat yang di-bookmark atau dibagikan membuka tampilan yang
   * berbeda dari yang dilihat pengguna, dan tombol Back tidak membatalkan
   * filter.
   *
   * Simpan filter di state DAN di URL berarti dua sumber kebenaran, dan
   * keduanya pasti akan berbeda pada satu titik. Jadi sekarang filter dibaca
   * langsung dari URL, dan satu-satunya cara mengubahnya adalah menulis URL.
   * Tidak ada efek yang menulis state, jadi tidak ada dua arah yang bisa
   * saling menimpa.
   *
   * `router.replace` dipakai supaya setiap ketukan tidak menumpuk riwayat, dan
   * `scroll: false` supaya daftar tidak melompat ke atas tiap filter berubah.
   * Nilai yang sedang default dihapus dari URL, bukan ditulis sebagai
   * `all`/`newest`, supaya alamat tanpa parameter tetap tanpa parameter.
   */
  const params = new URLSearchParams(searchParams.toString());
  const brandDariUrl = (params.get("brand") || "").trim();
  const condDariUrl = params.get("cond") || "";
  const sortDariUrl = params.get("sort") || "";

  /*
   * Kolom pencarian punya draf lokal, filter lain tidak.
   *
   * `q` adalah teks yang diketik orang, dan `value` input harus berubah
   * seketika setelah satu ketikan. Kalau `value` diambil langsung dari URL,
   * nilainya baru berubah setelah `router.replace` selesai sebagai transisi.
   * Sementara itu React mengembalikan DOM input ke nilai lama di sela itu.
   * akibatnya karakter yang diketik cepat hilang, karena ketikan berikutnya
   * membaca `e.target.value` yang sudah dikembalikan.
   *
   * Diuji di browser pada build lokal: mengetik "samsung" tanpa jeda
   * menyisakan `?q=g` di URL dan hanya "g" di kolom pencarian, enam karakter
   * hilang. Sebaliknya, filter merek, kondisi, dan urutan adalah tombol yang
   * diklik sekali, jadi nilainya boleh menunggu navigasi selesai dan tetap
   * dibaca dari URL tanpa draf.
   */
  /*
   * Query string terakhir yang kita minta, bukan yang terakhir sudah selesai.
   *
   * `searchParams` adalah URL yang sudah ter navigasi, jadi nilainya tertinggal
   * selama transisi masih berjalan. Memakainya sebagai dasar menuliskan filter
   * berarti perubahan kedua yang belum sempat selesai bisa menimpa perubahan
   * pertama, dan perbandingan yang sama membuat penulisan yang sebenarnya
   * perlu dianggap tidak berubah.
   *
   * Diuji di browser pada build lokal: mengetik "a" lalu langsung menghapus
   * karakter itu menghasilkan kolom kosong, tapi URL dan kolom kembali menjadi
   * `?q=a` setelah navigasi tertunda selesai. Karakter yang sudah dihapus
   * muncul lagi. Dasar di sini memakai query yang terakhir diminta supaya
   * perubahan kedua mulai dari perubahan pertama, bukan dari URL lama.
   */
  const kueriDiminta = React.useRef<string | null>(null);

  const qDariUrl = params.get("q") || "";
  const [search, setDraf] = React.useState(qDariUrl);
  const [qTerakhir, setQTerakhir] = React.useState(qDariUrl);

  // Pola resmi React untuk menyesuaikan state ketika nilai dari luar berubah.
  // `qTerakhir` mengingat nilai `q` URL terakhir yang sudah ikut disalin ke
  // draf. Ketika `q` di URL berubah karena orang lain yang mengubahnya,
  // misalnya tautan `?cond=new` di footer, tombol Back, atau tombol hapus di
  // navbar, draf ditulis ulang supaya kolom pencarian dan URL tidak berbeda.
  //
  // Perubahan `q` yang datang dari draf sendiri tidak perlu di sini: waktu
  // navigasi selesai, `q` URL sama dengan yang diketik, jadi `setDraf` dipanggil
  // dengan nilai yang sudah ada di kolom pencarian.
  if (qDariUrl !== qTerakhir) {
    setQTerakhir(qDariUrl);
    setDraf(qDariUrl);
  }

  // Ref dikosongkan hanya kalau query yang ter-commit sama dengan query yang
  // terakhir diminta.
  //
  // `router.replace` mengirim transisi asynchronous. Kalau navigasi yang lebih
  // lama selesai lebih dulu sementara query yang terbaru belum selesai,
  // `searchParams` akan berisi query lama itu. Mengosongkan ref tanpa syarat
  // akan membuang query yang masih tertunda, dan tulisan berikutnya memakai
  // URL lama sebagai dasar sehingga sebagian ketikan hilang.
  //
  // Ref tetap bertahan selama query yang diminta belum sampai, dan otomatis
  // kosong ketika query itu sampai, jadi tidak ada keadaan yang membekas.
  React.useEffect(() => {
    if (kueriDiminta.current === searchParams.toString()) {
      kueriDiminta.current = null;
    }
  }, [searchParams]);

  const selectedBrand = brandFromUrl(brandDariUrl, products);
  const selectedCondition =
    condDariUrl === "new" || condDariUrl === "second" ? condDariUrl : "all";
  const sortOrder: SortOrder =
    sortDariUrl === "lowest" || sortDariUrl === "highest" || sortDariUrl === "az"
      ? sortDariUrl
      : "newest";


  const setFilter = (kunci: string, nilai: string, bawaan: string) => {
    const dasar = kueriDiminta.current ?? searchParams.toString();
    const berikut = new URLSearchParams(dasar);
    if (nilai === bawaan || nilai === "") berikut.delete(kunci);
    else berikut.set(kunci, nilai);

    const kueri = berikut.toString();
    const pathname = new URL(window.location.href).pathname;
    if (kueri === dasar) return;
    kueriDiminta.current = kueri;
    router.replace(`${pathname}${kueri ? `?${kueri}` : ""}`, { scroll: false });
  };

  const setSearch = (nilai: string) => {
    setDraf(nilai);
    setFilter("q", nilai, "");
  };
  const setSelectedBrand = (nilai: string) => setFilter("brand", nilai, "all");
  const setSelectedCondition = (nilai: string) => setFilter("cond", nilai, "all");
  const setSortOrder = (nilai: SortOrder) => setFilter("sort", nilai, "newest");

  // Objek copy dimemo per locale. Tanpa ini memo NotifyCard tidak
  // pernah mengenai sasaran karena copy selalu objek baru tiap render.
  const noUnitCopy = React.useMemo(() => noUnitSectionCopy(locale), [locale]);

  // Kartu dasar dibangun sekali per snapshot data, bukan sekali per
  // ketikan. Draf pencarian berubah tiap tombol, dan daftar ini hanya
  // bergantung pada produk dan unit dari store, jadi useMemo dengan kunci
  // identitas array itu aman karena store mengganti array, tidak
  // memutasi isinya di tempat. Filter dan urutan di bawah tetap berjalan
  // pada setiap perubahan kata kunci, tetapi biayanya di bawah satu
  // milidetik pada batas etalase.
  const allCardItems = React.useMemo(() => {
    const catalog = buildCardCatalog(products, inventoryUnits);
    return sellableUnits(inventoryUnits).map((u) =>
      toCardItemFromCatalog(u, catalog)
    );
  }, [products, inventoryUnits]);

  // Pencarian ditunda: kolom input tetap responsif saat mengetik, dan tiga
  // daftar turunan di bawah baru dihitung ulang setelah React sempat
  // menampilkan ketikan terbaru.
  const deferredSearch = React.useDeferredValue(search);

  // Dua kelompok yang tidak boleh tertukar.
  //
  // soldOutProducts adalah model yang pernah punya unit tapi sekarang tidak ada
  // yang bisa dijual. Dulu bagian ini disaring dari unit berstatus "sold",
  // padahal v_public_inventory hanya mengirim unit available, jadi di produksi
  // daftar ini selalu kosong dan bagian "Baru saja habis" tidak pernah muncul.
  // Sekarang sumbernya perproduk, bukan perunit.
  //
  // Satu useMemo untuk ketiga hasil: satu ketikan tidak lagi menyaring tiga
  // daftar dan mengurutkan ulang kartu berkali-kali.
  const { soldOutProducts, newProducts, items } = React.useMemo(() => {
    const filterOpts = {
      brand: selectedBrand,
      condition: selectedCondition,
      query: deferredSearch,
    };
    return {
      soldOutProducts: filterProducts(
        listSoldOutProducts(products, inventoryUnits),
        filterOpts
      ),
      // Produk yang belum pernah punya unit satu pun. Batteri mana pun: bukan
      // sold, bukan in_service, bukan reserved.
      newProducts: filterProducts(
        listProductsWithoutUnits(products, inventoryUnits),
        filterOpts
      ),
      items: sortItems(filterItems(allCardItems, filterOpts), sortOrder),
    };
  }, [
    products,
    inventoryUnits,
    allCardItems,
    selectedBrand,
    selectedCondition,
    deferredSearch,
    sortOrder,
  ]);
  const soldOutCopy = React.useMemo(() => soldOutSectionCopy(locale), [locale]);

  return (
    <div className="bg-paper">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="rise max-w-2xl text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
          {locale === "en" ? "Every phone in the shop" : "Semua HP yang ada di toko"}
        </h1>
        <p className="rise mt-2 max-w-2xl text-sm text-muted" style={{ animationDelay: "80ms" }}>
          {items.length} {locale === "en" ? "units, price includes store warranty" : "unit, harga termasuk garansi toko"}
        </p>

        <div className="rise mt-5" style={{ animationDelay: "160ms" }}>
          <StockFilter
            locale={locale}
            search={search}
            onSearchChange={setSearch}
            brand={selectedBrand}
            onBrandChange={setSelectedBrand}
            condition={selectedCondition}
            onConditionChange={setSelectedCondition}
            sort={sortOrder}
            onSortChange={setSortOrder}
            searchId="catalog-search"
          />
        </div>

        {/* Heading level 2 untuk hasil katalog: judul kartu produk adalah h3,
            jadi tanpa ini hierarki melompat h1 ke h3. Teks ini juga memberi
            titik navigasi heading bagi pembaca layar, bukan sekadar pengisi. */}
        <h2 className="sr-only">
          {locale === "en" ? "Catalog results" : "Hasil katalog"}
        </h2>

        {items.length === 0 && isHydrating && products.length === 0 ? (
          // Navigasi lunak dari rute teks dengan seed terpangkas: snapshot
          // penuh sedang diambil store. Skeleton ini mencegah keadaan
          // katalog kosong palsu tampil dan bergeser sesudah data datang.
          <div aria-hidden="true" className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="rounded-xl border border-line bg-card p-4">
                <div className="aspect-[4/3] animate-pulse rounded-lg bg-paper" />
                <div className="mt-3 h-3 w-2/3 animate-pulse rounded bg-paper" />
                <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-paper" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div role="status" className="rise mt-4 rounded-xl border border-dashed border-line bg-card px-4 py-14 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft">
              <Smartphone className="h-6 w-6 text-accent-deep" />
            </span>
            <p className="mt-3 text-base font-extrabold text-ink">
              {locale === "en" ? "Nothing matches" : "Tidak ada yang cocok"}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted">
              {locale === "en" ? "Try another keyword or filter." : "Coba kata kunci atau filter lain."}
            </p>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {/* Kartu masuk berurutan memakai rise yang sama dengan header
                halaman, delay dibatasi 6 langkah: katalog bisa puluhan
                kartu, dan kartu ke-30 yang menunggu 2,7 detik tak terlihat
                terasa rusak. Kunci tetap unitId supaya kartu yang bertahan
                saat filter berubah tidak memutar ulang animasi masuknya,
                dan hanya kartu baru yang masuk yang bergerak. */}
            {items.map((item, i) => (
              <div key={item.unitId} className="rise h-full" style={{ animationDelay: `${Math.min(i, 6) * 70}ms` }}>
                <MemoProductCard item={item} locale={locale} waNumber={cleanWa} sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" />
              </div>
            ))}
          </div>
        )}

        {soldOutProducts.length > 0 && (
          <section aria-label={soldOutCopy.heading} className="mt-10">
            <div className="rise">
              <h2 className="max-w-xl text-2xl font-extrabold tracking-tight text-ink">
                {soldOutCopy.heading}
              </h2>
              <p className="mt-1 max-w-xl text-[13px] text-muted">
                {soldOutCopy.intro}
              </p>
              <p className="mt-1 max-w-xl text-[13px] text-muted">
                {soldOutCopy.requestNote}
              </p>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {soldOutProducts.map((p, i) => (
                <div key={p.id} className="rise h-full" style={{ animationDelay: `${Math.min(i, 6) * 70}ms` }}>
                  <MemoNotifyCard
                    product={p}
                    locale={locale}
                    waNumber={cleanWa}
                    copy={soldOutCopy}
                    alasan="sold_out"
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        {newProducts.length > 0 && (
          <section aria-label={noUnitCopy.heading} className="mt-10">
            <div className="rise">
              <h2 className="max-w-xl text-2xl font-extrabold tracking-tight text-ink">
                {noUnitCopy.heading}
              </h2>
              <p className="mt-1 max-w-xl text-[13px] text-muted">
                {noUnitCopy.intro}
              </p>
              <p className="mt-1 max-w-xl text-[13px] text-muted">
                {noUnitCopy.requestNote}
              </p>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {newProducts.map((p, i) => (
                <div key={p.id} className="rise h-full" style={{ animationDelay: `${Math.min(i, 6) * 70}ms` }}>
                  <MemoNotifyCard
                    product={p}
                    locale={locale}
                    waNumber={cleanWa}
                    copy={noUnitCopy}
                    alasan="never_had_unit"
                  />
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="rise mt-8 rounded-xl border border-line bg-card p-5 text-center">
          <p className="text-sm font-bold text-ink">
            {locale === "en" ? "Looking for something else?" : "Cari yang lain?"}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted">
            {locale === "en"
              ? "Tell us the model. If a matching second unit comes in, you hear first."
              : "Sebutkan tipenya. Kalau unit second yang cocok masuk, Anda dikabari duluan."}
          </p>
          <a
            href={`https://wa.me/${cleanWa}?text=${encodeURIComponent(
              locale === "en"
                ? "Hello At Cell, I am looking for a phone. What is ready right now?"
                : "Halo At Cell, saya cari HP. Apa yang ready sekarang?"
            )}`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-lg bg-wa-deep px-5 text-[13px] font-bold text-white transition-[filter,transform] duration-200 ease-out hover:brightness-95 motion-safe:active:scale-[0.98]"
          >
            <MessageCircle className="h-4 w-4" /> {locale === "en" ? "Ask on WA" : "Tanya via WA"}
          </a>
        </div>
      </div>
    </div>
  );
}
