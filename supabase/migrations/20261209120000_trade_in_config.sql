-- Konfigurasi tukar tambah yang bisa diubah staf tanpa menyentuh kode.
--
-- Sebelum migration ini, daftar model trade-in, basis taksiran per
-- model, faktor penyimpanan, dan penalti kondisi semuanya hardcode di
-- src/lib/trade-in-models.ts dan halaman publik. Migration ini hanya
-- menyiapkan tempat datanya:
--
--   products.trade_in_enabled      model ikut daftar trade-in atau tidak
--   products.trade_in_price_idr    override basis taksiran (null = pakai
--                                  harga acuan default_price yang sudah
--                                  bisa diubah admin/sales)
--   store_settings.trade_in_rules  faktor storage dan penalti kondisi
--                                  sebagai JSONB dengan default yang sama
--                                  persis dengan angka hardcode lama
--
-- Migration ini additive dan idempotent terhadap pemanggilan ulang
-- (`if not exists`) supaya aman dijalankan oleh runbook ledger manual.
-- Kode aplikasi tetap berjalan sebelum migration diterapkan: tanpa
-- kolom-kolom ini ia memakai harga acuan katalog dan DEFAULT_TRADE_IN_RULES.

alter table public.products
  add column if not exists trade_in_enabled boolean not null default true;

alter table public.products
  add column if not exists trade_in_price_idr integer;

alter table public.products
  drop constraint if exists products_trade_in_price_check;

alter table public.products
  add constraint products_trade_in_price_check
  check (trade_in_price_idr is null or trade_in_price_idr > 0);

alter table public.store_settings
  add column if not exists trade_in_rules jsonb not null default '{
    "storageBands": [
      {"minGb": 1024, "factor": 1.3},
      {"minGb": 512, "factor": 1.2},
      {"minGb": 256, "factor": 1.1}
    ],
    "smallStorageGb": 64,
    "smallStorageFactor": 0.9,
    "screenMinorScratchesPenalty": 0.1,
    "screenCrackedPenalty": 0.35,
    "bodyMinorDentsPenalty": 0.08,
    "bodyHeavyWearPenalty": 0.2,
    "batteryLowThreshold": 80,
    "batteryLowPenalty": 0.1,
    "biometricPenalty": 0.25,
    "cameraPenalty": 0.2,
    "boxBonus": 0.05,
    "minEstimate": 1000000,
    "roundStep": 50000
  }'::jsonb;

comment on column public.products.trade_in_enabled is
  'Model ikut daftar tukar tambah publik. Diubah admin/sales.';
comment on column public.products.trade_in_price_idr is
  'Override basis taksiran tukar tambah. Null berarti pakai default_price.';
comment on column public.store_settings.trade_in_rules is
  'Aturan taksiran tukar tambah yang bisa diubah admin: faktor storage, penalti kondisi, minimum, dan langkah pembulatan.';
