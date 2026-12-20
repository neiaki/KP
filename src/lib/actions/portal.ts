"use server";

import { inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import { inventoryUnits } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import type { InventoryUnit } from "@/types";
import {
  fail,
  ok,
  requireRole,
  toISO,
  type ActionResult,
} from "./_helpers";
import { mapUnit, type TransactionRow } from "./_mappers";
import { getPublicSnapshot, getPublicStoreSettings } from "./public";
import { getCachedPublicSnapshot } from "@/lib/public-snapshot-cache";
import { loadAdditionalSource } from "./_additional-source";
import { assemblePortalSnapshot } from "./_portal-snapshot";
import type { PortalSnapshot as PortalSnapshotResult } from "./_portal-snapshot";

export type { PortalSnapshot } from "./_portal-snapshot";

const TRANSACTION_SELECT =
  "*,transaction_items(*,inventory_units(*)),trade_in_records(*)";

/** Baris trade_in_records yang dipakai untuk melabeli unit tanpa katalog. */
type TradeInLabelRow = {
  resulting_unit_id: number | null;
  original_brand_model: string;
};

/**
 * Ambil satu snapshot data portal setelah role tervalidasi. Provider client
 * memakai ini sebagai sumber data live; query tetap mengikuti RLS Supabase.
 */
export async function getPortalSnapshot(): Promise<ActionResult<PortalSnapshotResult>> {
  const guard = await requireRole(["admin", "sales", "technician", "customer"]);
  if ("error" in guard) return fail(guard.error);
  const supabase = await createClient();

  const productsQuery = supabase
    .from("products")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  const unitsQuery = supabase
    .from("inventory_units")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1000);
  const transactionsQuery = supabase
    .from("transactions")
    .select(TRANSACTION_SELECT)
    .order("created_at", { ascending: false })
    .limit(500);
  const ticketsQuery = supabase
    .from("service_tickets")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(500);
  const profilesQuery = supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);

  // Bacaan sampingan dimulai sekarang, sejajar dengan Promise.all utama.
  // Pengaturan toko, snapshot publik customer, dan label trade-in tidak
  // bergantung pada lima query utama, jadi menjalankannya sesudahnya
  // hanya menambah RTT serial pada waktu dinding snapshot. Ketiga
  // promise di bawah tidak pernah menolak: loadAdditionalSource sudah
  // menelan galat pemanggilnya, dan label trade-in menangkap gagal
  // bacanya sendiri seperti perilaku lama yang memakai baris kosong.
  // Pengaturan dibaca dari cache snapshot proses bila segar, sama
  // seperti StoreJsonLd. Hanya entri segar yang dipakai: mutasi
  // pengaturan menginvalidasi cache itu, jadi jawaban segar tidak
  // pernah mendahului perubahan staf. Cache miss jatuh ke panggilan
  // lama. Cache hit juga tidak memotong kuota baca publik karena
  // bacaan internal portal ini bukan sapuan etalase publik.
  const settingsPromise = loadAdditionalSource(
    () => {
      const cached = getCachedPublicSnapshot();
      if (cached) return Promise.resolve(ok(cached.storeSettings));
      return getPublicStoreSettings();
    },
    "Pengaturan toko belum bisa dimuat. Periksa koneksi lalu muat ulang halaman."
  );
  const publicSnapshotPromise =
    guard.profile.role === "customer"
      ? loadAdditionalSource(
          () => {
            // Sama seperti pengaturan di atas: entri cache yang masih segar
            // dipakai tanpa memotong kuota baca publik. Kuota publik itu
            // berbagi bucket per IP dengan etalase, jadi IP toko yang ramai
            // bisa habis kuotanya dari browsing publik dan snapshot portal
            // pelanggan ikut gagal padahal salinannya masih segar di proses.
            // Cache miss tetap lewat getPublicSnapshot() seperti semula.
            const cached = getCachedPublicSnapshot();
            if (cached) return Promise.resolve(ok(cached));
            return getPublicSnapshot();
          },
          "Data portal belum bisa dimuat. Periksa koneksi lalu muat ulang halaman."
        )
      : null;
  const tradeInLabelsPromise =
    guard.profile.role === "customer"
      ? null
      : (async (): Promise<Map<number, string>> => {
          const tradeInLabels = new Map<number, string>();
          try {
            const { data: tradeInRows } = await supabase
              .from("trade_in_records")
              .select("resulting_unit_id, original_brand_model")
              .limit(2000);
            for (const row of (tradeInRows ?? []) as TradeInLabelRow[]) {
              if (row.resulting_unit_id === null) continue;
              // Baris pertama yang menang kalau-kalau ada duplikat. Isinya sama
              // untuk satu unit, jadi hasilnya tidak bergantung urutan.
              if (!tradeInLabels.has(row.resulting_unit_id)) {
                tradeInLabels.set(row.resulting_unit_id, row.original_brand_model);
              }
            }
          } catch {
            return tradeInLabels;
          }
          return tradeInLabels;
        })();

  if (guard.profile.role === "customer") {
    transactionsQuery.eq("customer_id", guard.profile.id);
    ticketsQuery.eq("customer_id", guard.profile.id);
  }

  // Query yang hasilnya dibuang untuk peran tertentu tidak dieksekusi
  // sama sekali. Builder PostgREST baru berjalan saat di-await lewat
  // Promise.all di bawah, jadi menggantinya dengan promise selesai
  // menghilangkan RTT dan beban DB tanpa mengubah bentuk hasil.
  //
  // Teknisi hanya membuka servis dan akun. Halaman servis tidak membaca
  // products, dan transaksi teknisi memang dikosongkan sebelum snapshot
  // dirakit, jadi query produk dan transaksi bersarang yang paling berat
  // itu sepasang pemborosan pada setiap muat snapshot teknisi. Akun
  // teknisi hanya menyentuh products dari dalam loop transaksi yang
  // kosong untuknya.
  //
  // Customer tidak menerima inventory_units lewat RLS dan daftar unitnya
  // diganti snapshot publik di bawah, jadi query unit sebaris 1000 itu
  // juga dibuang utuh untuk customer.
  const queryResults = await Promise.all([
    guard.profile.role === "technician"
      ? Promise.resolve({ data: [], error: null })
      : productsQuery,
    guard.profile.role === "customer"
      ? Promise.resolve({ data: [], error: null })
      : unitsQuery,
    guard.profile.role === "technician"
      ? Promise.resolve({ data: [], error: null })
      : transactionsQuery,
    ticketsQuery,
    guard.profile.role === "customer"
      ? Promise.resolve({ data: [], error: null })
      : profilesQuery,
  ]).catch(() => null);
  if (!queryResults) return fail("Data portal belum bisa dimuat. Periksa koneksi lalu muat ulang halaman.");
  const [productsResult, unitsResult, transactionsResult, ticketsResult, profilesResult] =
    queryResults;

  const firstError =
    productsResult.error ??
    unitsResult.error ??
    transactionsResult.error ??
    ticketsResult.error ??
    profilesResult.error;
  if (firstError) return fail("Data portal belum bisa dimuat. Periksa koneksi lalu muat ulang halaman.");
  if (
    !Array.isArray(productsResult.data) ||
    !Array.isArray(unitsResult.data) ||
    !Array.isArray(transactionsResult.data) ||
    !Array.isArray(ticketsResult.data) ||
    (guard.profile.role !== "customer" && !Array.isArray(profilesResult.data))
  ) {
    return fail("Data portal belum bisa dimuat. Periksa koneksi lalu muat ulang halaman.");
  }

  const transactionRows = transactionsResult.data as unknown as TransactionRow[];

  // Unit milik customer untuk transaksi mereka hanya bergantung pada
  // transactionRows di atas, bukan pada snapshot publik. Query itu
  // dimulai sekarang sejajar dengan snapshot publik, lalu di-await di
  // titik pakai sesudah snapshot. Promise ini tidak pernah menolak:
  // galat baca dan DB tidak tersedia sama-sama menjadi null dan
  // diterjemahkan menjadi pesan gagal yang sama di titik pakai.
  const customerUnitRowsPromise =
    guard.profile.role === "customer"
      ? (async (): Promise<Array<typeof inventoryUnits.$inferSelect> | null> => {
          try {
            const unitIds = Array.from(
              new Set(
                transactionRows.flatMap((row) =>
                  (row.transaction_items ?? []).map((item) => item.unit_id)
                )
              )
            );
            if (unitIds.length === 0) return [];
            const db = getDb();
            if (!db) return null;
            return await db
              .select()
              .from(inventoryUnits)
              .where(inArray(inventoryUnits.id, unitIds));
          } catch {
            return null;
          }
        })()
      : null;

  // Inventory tidak diexpos oleh RLS untuk customer. Public snapshot hanya
  // memuat unit available dan tidak pernah membawa purchase_cost.
  let portalInventoryUnits: InventoryUnit[];
  if (guard.profile.role === "customer") {
    const publicResult = publicSnapshotPromise
      ? await publicSnapshotPromise
      : null;
    if (!publicResult?.ok) {
      return fail(
        publicResult?.error ??
          "Data portal belum bisa dimuat. Periksa koneksi lalu muat ulang halaman."
      );
    }
    portalInventoryUnits = publicResult.data.inventoryUnits;
  } else {
    // Unit trade-in punya product_id NULL karena tidak punya baris katalog,
    // jadi dari products tidak ada apa pun yang bisa ditampilkan. Label
    // aslinya ada di trade_in_records.original_brand_model.
    //
    // Query label ini sengaja terpisah dari unitsQuery, bukan di-embed.
    // Embed lewat PostgREST akan mengalikan baris inventory_units untuk
    // unit yang punya lebih dari satu trade_in_records (resulting_unit_id
    // tidak punya UNIQUE), dan itu juga bisa menggeser urutan created_at.
    // Dengan query terpisah, himpunan baris inventory_units dan urutannya
    // dijamin tidak berubah. Bacaannya sendiri sudah dimulai sejajar
    // dengan query utama di atas.
    const tradeInLabels = tradeInLabelsPromise
      ? await tradeInLabelsPromise
      : new Map<number, string>();
    const semuaUnit = unitsResult.data as unknown as Array<
      Parameters<typeof mapUnit>[0]
    >;
    // Teknisi tidak membuka inventaris (rute /portal/inventory tertutup
    // untuknya di access.ts); satu-satunya kebutuhan UI-nya adalah
    // mencocokkan unit dari IMEI tiket servis. Daftar 1000 unit ber-IMEI
    // utuh tidak perlu ikut terkirim ke browsernya.
    const unitTiketTeknisi =
      guard.profile.role === "technician"
        ? new Set(
            (ticketsResult.data as Array<{ imei_or_sn?: unknown }>).map((t) =>
              typeof t.imei_or_sn === "string" ? t.imei_or_sn.trim() : ""
            )
          )
        : null;
    portalInventoryUnits = (
      unitTiketTeknisi
        ? semuaUnit.filter((u) => u.imei !== null && unitTiketTeknisi.has(u.imei))
        : semuaUnit
    ).map((unit) => ({
      // Teknisi tidak membuka halaman finansial, jadi modal beli tidak
      // ikut terkirim ke browsernya.
      ...mapUnit(unit, guard.profile.role !== "technician"),
      trade_in_model: tradeInLabels.get(unit.id),
    }));
  }

  const productRows = productsResult.data as unknown as Parameters<
    typeof assemblePortalSnapshot
  >[0]["productRows"];
  // Teknisi dibatasi proxy dari dashboard/POS/reports. Transaksi penuh
  // (nama/nomor pelanggan dan total) tidak perlu masuk snapshot servisnya.
  const visibleTransactionRows =
    guard.profile.role === "technician" ? [] : transactionRows;
  if (guard.profile.role === "customer") {
    // Nested inventory_units tidak diexpos oleh RLS kepada customer. Ambil
    // hanya unit yang sudah terikat ke transaksi milik akun ini lewat DB
    // server-side, lalu jangan kirim purchase_cost ke browser.
    const unitIds = Array.from(
      new Set(
        transactionRows.flatMap((row) =>
          (row.transaction_items ?? []).map((item) => item.unit_id)
        )
      )
    );
    if (unitIds.length > 0) {
      const unitRows = customerUnitRowsPromise
        ? await customerUnitRowsPromise
        : null;
      if (!unitRows) {
        return fail("Data portal belum bisa dimuat. Periksa koneksi lalu muat ulang halaman.");
      }
      const unitsById = new Map(
        unitRows.map((unit) => [
          unit.id,
          {
            id: unit.id,
            product_id: unit.productId,
            imei: unit.imei,
            condition: unit.condition,
            status: unit.status,
            purchase_cost: unit.purchaseCost,
            selling_price: unit.sellingPrice,
            created_at: toISO(unit.createdAt),
          },
        ])
      );
      transactionRows.forEach((row) => {
        if (!row.transaction_items) return;
        row.transaction_items = row.transaction_items.map((item) => ({
          ...item,
          inventory_units: unitsById.get(item.unit_id) ?? item.inventory_units,
        }));
      });
    }
  }
  const ticketRows = ticketsResult.data as unknown as Parameters<
    typeof assemblePortalSnapshot
  >[0]["serviceTicketRows"];
  const rawProfileRows =
    guard.profile.role === "customer"
      ? []
      : (profilesResult.data as unknown as Parameters<
          typeof assemblePortalSnapshot
        >[0]["profileRows"]);
  // Teknisi tidak menerima nomor telepon/email seluruh profil. Nama dan
  // peran tetap ada supaya penugasan tiket bisa ditampilkan.
  const profileRows =
    guard.profile.role === "technician"
      ? rawProfileRows.map((row) => ({ ...row, phone_number: "", email: "" }))
      : rawProfileRows;

  const settingsResult = await settingsPromise;
  if (!settingsResult.ok) return fail(settingsResult.error);

  // Penanda eksplisit bila snapshot menyentuh batas query: UI memperingatkan
  // bahwa daftar ini mungkin tidak lengkap, alih-alih terlihat hilang sebab.
  const truncated =
    productsResult.data.length >= 500 ||
    unitsResult.data.length >= 1000 ||
    transactionsResult.data.length >= 500 ||
    ticketsResult.data.length >= 500;
  return ok(
    assemblePortalSnapshot({
      profile: guard.profile,
      storeSettings: settingsResult.data,
      productRows,
      inventoryUnits: portalInventoryUnits,
      transactionRows: visibleTransactionRows,
      serviceTicketRows: ticketRows,
      profileRows,
      truncated,
    })
  );
}
