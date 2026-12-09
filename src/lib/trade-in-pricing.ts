import { IPHONE_LINEUP, storageLabel } from "./trade-in-models.ts";

/*
 * Mesin taksiran tukar tambah yang bisa diubah staf tanpa menyentuh kode.
 *
 * Dua sumber yang bisa diubah manusia sekarang terpisah dari rumus:
 *
 *   - Pilihan model dan harga dasar berasal dari katalog produk
 *     (`products`). Harga acuan di Master Produk / Etalase & Harga yang
 *     sudah bisa diubah admin dan sales menjadi basis taksiran, dengan
 *     override per model lewat `trade_in_price_idr` bila kolomnya sudah
 *     dimigrasi, dan model bisa dikeluarkan dari daftar trade-in lewat
 *     `trade_in_enabled = false`.
 *   - Faktor penyimpanan dan penalti kondisi adalah `TradeInRules` di
 *     bawah. Nilai defaultnya persis angka yang sebelumnya hardcode di
 *     halaman trade-in publik, dan kolom `store_settings.trade_in_rules`
 *     (JSONB) disiapkan migration 20261209120000 untuk menampung salinan
 *     yang bisa diubah admin dari halaman pengaturan.
 *
 * Modul ini murni: tanpa React, tanpa store, tanpa import berat, supaya
 * bisa dites node langsung dan dipakai halaman publik maupun POS.
 */

export { storageLabel };

export type TradeInModelOption = {
  /** Nilai yang dikirim form dan pesan WhatsApp, mis. "Apple iPhone 15". */
  value: string;
  brand: string;
  basePrice: number;
  storages: number[];
};

/** Bentuk minimal produk katalog yang dipakai membangun pilihan model. */
export type TradeInCatalogProduct = {
  brand: string;
  model_name: string;
  default_price: number;
  /** Opsional sampai migration trade_in_config diterapkan. */
  trade_in_enabled?: boolean;
  trade_in_price_idr?: number | null;
};

export const GLOBAL_TRADE_IN_STORAGES: number[] = [64, 128, 256, 512, 1024];

export function buildTradeInOptions(
  products: TradeInCatalogProduct[]
): TradeInModelOption[] {
  const seen = new Set<string>();
  const hasil: TradeInModelOption[] = [];
  for (const product of products) {
    if (product.trade_in_enabled === false) continue;
    const base =
      typeof product.trade_in_price_idr === "number" && product.trade_in_price_idr > 0
        ? product.trade_in_price_idr
        : product.default_price;
    if (!Number.isFinite(base) || base <= 0) continue;
    const brand = product.brand.trim();
    const model = product.model_name.trim();
    if (brand === "" || model === "") continue;
    const value = `${brand} ${model}`;
    if (seen.has(value)) continue;
    seen.add(value);
    hasil.push({ value, brand, basePrice: base, storages: [...GLOBAL_TRADE_IN_STORAGES] });
  }
  return hasil;
}

/** Pilihan bawaan persis daftar hardcode lama, untuk katalog kosong. */
export function defaultTradeInOptions(): TradeInModelOption[] {
  const hasil: TradeInModelOption[] = [];
  for (const series of IPHONE_LINEUP) {
    for (const model of series.models) {
      hasil.push({
        value: model.value,
        brand: "Apple",
        basePrice: model.base,
        storages: [...series.storage],
      });
    }
  }
  return hasil;
}

export function resolveTradeInOptions(
  products: TradeInCatalogProduct[]
): TradeInModelOption[] {
  const dariKatalog = buildTradeInOptions(products);
  return dariKatalog.length > 0 ? dariKatalog : defaultTradeInOptions();
}

export type TradeInRules = {
  storageBands: Array<{ minGb: number; factor: number }>;
  smallStorageGb: number;
  smallStorageFactor: number;
  screenMinorScratchesPenalty: number;
  screenCrackedPenalty: number;
  bodyMinorDentsPenalty: number;
  bodyHeavyWearPenalty: number;
  batteryLowThreshold: number;
  batteryLowPenalty: number;
  biometricPenalty: number;
  cameraPenalty: number;
  boxBonus: number;
  minEstimate: number;
  roundStep: number;
};

/** Angka yang sama persis dengan hitungan hardcode sebelumnya. */
export const DEFAULT_TRADE_IN_RULES: TradeInRules = {
  storageBands: [
    { minGb: 1024, factor: 1.3 },
    { minGb: 512, factor: 1.2 },
    { minGb: 256, factor: 1.1 },
  ],
  smallStorageGb: 64,
  smallStorageFactor: 0.9,
  screenMinorScratchesPenalty: 0.1,
  screenCrackedPenalty: 0.35,
  bodyMinorDentsPenalty: 0.08,
  bodyHeavyWearPenalty: 0.2,
  batteryLowThreshold: 80,
  batteryLowPenalty: 0.1,
  biometricPenalty: 0.25,
  cameraPenalty: 0.2,
  boxBonus: 0.05,
  minEstimate: 1_000_000,
  roundStep: 50_000,
};

export function storageFactorFor(gb: number, rules: TradeInRules = DEFAULT_TRADE_IN_RULES): number {
  for (const band of rules.storageBands) {
    if (gb >= band.minGb) return band.factor;
  }
  if (gb <= rules.smallStorageGb) return rules.smallStorageFactor;
  return 1;
}

export type TradeInConditionInput = {
  basePrice: number;
  storageGb: number;
  screenCondition: "good" | "minor_scratches" | "cracked";
  bodyCondition: "flawless" | "minor_dents" | "heavy_wear";
  batteryHealth: number;
  biometricWorks: boolean;
  cameraWorks: boolean;
  boxIncluded: boolean;
};

/** Rumus yang sama dengan calculateValuation versi hardcode sebelumnya. */
export function estimateTradeIn(
  input: TradeInConditionInput,
  rules: TradeInRules = DEFAULT_TRADE_IN_RULES
): number {
  const base = Math.round(input.basePrice * storageFactorFor(input.storageGb, rules));
  let multiplier = 1.0;
  if (input.screenCondition === "minor_scratches") multiplier -= rules.screenMinorScratchesPenalty;
  if (input.screenCondition === "cracked") multiplier -= rules.screenCrackedPenalty;
  if (input.bodyCondition === "minor_dents") multiplier -= rules.bodyMinorDentsPenalty;
  if (input.bodyCondition === "heavy_wear") multiplier -= rules.bodyHeavyWearPenalty;
  if (input.batteryHealth < rules.batteryLowThreshold) multiplier -= rules.batteryLowPenalty;
  if (!input.biometricWorks) multiplier -= rules.biometricPenalty;
  if (!input.cameraWorks) multiplier -= rules.cameraPenalty;
  if (input.boxIncluded) multiplier += rules.boxBonus;
  const step = rules.roundStep > 0 ? rules.roundStep : 1;
  return Math.max(rules.minEstimate, Math.round((base * multiplier) / step) * step);
}
