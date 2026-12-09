# Trade-in Dinamis: Model, Harga, dan Aturan dari Katalog

Status: **Fase 1 terimplementasi. Fase 2 menunggu sesi etalase
profesional selesai digabung** karena file action dan halaman setting
yang disentuhnya sedang berubah di sesi paralel.

## Masalah sebelumnya

Halaman `/id/trade-in` dan dropdown trade-in di POS memakai daftar
iPhone hardcode di `src/lib/trade-in-models.ts`: seri, storage, dan
basis taksiran per model ditulis di kode, begitu juga faktor storage
dan penalti kondisi di komponen halaman. Mengubah satu harga berarti
deploy kode. Model Android tidak ada di daftar sama sekali.

## Rancangan

Sumber kebenaran dibagi dua, sesuai siapa yang mengubahnya:

| Yang diubah staf | Sumbernya | Siapa yang mengubah |
|---|---|---|
| Model yang diterima dan basis taksiran per model | Katalog `products`: merek, model, harga acuan `default_price`. Override per model lewat `trade_in_price_idr`, pengecualian lewat `trade_in_enabled = false` | Admin dan sales lewat Master Produk / Etalase and Harga (sudah ada) |
| Faktor storage, penalti kondisi, minimum taksiran, langkah pembulatan | `store_settings.trade_in_rules` (JSONB) | Admin lewat Profil Publik Toko (Fase 2) |

Mesin hitungnya satu modul murni `src/lib/trade-in-pricing.ts`:
`buildTradeInOptions` menyaring katalog menjadi pilihan model,
`estimateTradeIn` menjalankan rumus lama persis (dijaga test paritas),
dan `resolveTradeInOptions` jatuh ke daftar bawaan lama hanya bila
katalog kosong. POS dan halaman publik memakai daftar yang sama.

## Fase 1 (sudah terimplementasi)

- Mesin pricing murni plus test paritas terhadap rumus hardcode lama
  (`tests/trade-in-pricing.test.ts`).
- Halaman publik `/trade-in` membangun pilihan model dari katalog
  produk yang sudah dimuat store. Model dengan harga acuan nol tidak
  tampil, mengikuti aturan kartu etalase yang sudah ada. Label daftar
  menjadi per merek, bukan lagi khusus iPhone.
- Dropdown trade-in POS memakai sumber yang sama.
- Migration `20261209120000_trade_in_config.sql` menyiapkan kolom
  `products.trade_in_enabled`, `products.trade_in_price_idr`, dan
  `store_settings.trade_in_rules` dengan default yang sama persis
  dengan angka hardcode lama. Migration diterapkan lewat runbook
  ledger biasa, bukan oleh kode aplikasi.

Perilaku sebelum migration diterapkan: kode lama dan baru sama-sama
jalan, karena kolom opsional dibaca defensif dan aturan memakai
default di modul pricing.

## Fase 2 (setelah branch etalase-profesional masuk main)

File yang disentuh sesi paralel saat ini adalah `src/lib/actions/
products.ts`, `settings.ts`, `public.ts`, `src/lib/shop.ts`, dan
`src/lib/store.ts`. Fase 2 dikerjakan setelah file-file itu stabil:

1. Schema Drizzle dan tipe domain menerima tiga kolom baru.
2. Action produk menerima toggle menerima trade-in dan override
   harga, divalidasi dengan role yang sama seperti harga acuan.
3. Action dan halaman pengaturan menerima `trade_in_rules` sebagai
   JSON tervalidasi (semua faktor di rentang wajar, minimum dan
   langkah positif), yang menggantikan `DEFAULT_TRADE_IN_RULES` di
   halaman publik dan POS bila sudah terisi.
4. Snapshot publik mengekspos aturan yang berlaku agar hitungan di
   browser sama dengan hitungan server.
5. Test baru untuk validasi aturan tidak valid dan untuk model yang
   dinonaktifkan tidak muncul di halaman publik maupun POS.

## Yang tidak berubah

- Estimasi tetap bukan harga final: cek fisik di konter yang
  memutuskan, tertulis di halaman dan pesan WhatsApp.
- IMEI tetap wajib tepat 15 digit bila diisi.
- Target unit etalase (`?unit=`) dan perhitungan selisihnya tidak
  berubah.
