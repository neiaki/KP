# Status, Backlog, dan Keputusan Owner

Diperbarui: 21 Desember 2026

Dokumen ini satu-satunya sumber status pekerjaan yang masih terbuka. Riwayat
rilis dan catatan yang sudah selesai ada di Git history, bukan dipertahankan di
sini.

## 1. Keadaan repo

- Baseline sebelum patch Next.js: `4114737`; patch Next.js 16.4.6 sudah masuk
  `main` di `0a3b31a`. `Z-file/folder sensitif/LAPORAN/` tetap lokal dan
  tidak dilacak Git.
- `Dockerfile.coolify` kini dipin ke image
  `sha-de50bc47fb6b486d6f8bc69bbe5e9308050da0c2` (ditetapkan oleh
  commit `2930e51`). Perubahan pin menyiapkan rollout, tetapi belum
  membuktikan deployment Coolify production sudah diperbarui.
- Jangan menganggap perubahan lokal sudah masuk remote sebelum
  `git status --short --branch` diperiksa.
- Pin image production ada di baris `FROM` `Dockerfile.coolify`. Pin itu belum
  membuktikan production sudah menjalankan commit tersebut; verifikasi lewat
  Coolify dan health check.
- Audit run-1 mencatat 0 confirmed dan satu lead rate limiter
  `needs_validation`. Run-2 parsial belum lengkap karena provider `opencode2`
  tidak tersedia: 6 unit blocked dan 27 deferred. Laporan ada di luar repo,
  pada `~/security-audit-skill/KP/run-2/`.
- CI, security, database contract tests, build image, dan deployment Vercel
  untuk `2e6e338` lulus. CI mencakup tests, typecheck, lint, dan production
  build.
- Cookie sesi live hanya satu per browser, jadi login di satu tab mengganti
  sesi semua tab lain di domain yang sama. Tab yang digantikan diberi tahu
  lewat penanda `atcell-session-heartbeat` dan memuat ulang snapshot saat
  kembali fokus (`src/lib/session-tab.ts`); untuk uji beberapa peran
  sekaligus tetap perlu window incognito atau profil browser terpisah.
- Pilot Go ops dimulai di `services/ops-go/` sebagai binary shadow satu
  subcommand untuk watchdog dan reaper: dry-run adalah default reaper,
  direktori state watchdog shadow terpisah dari milik shell, dan skrip
  shell tetap kanonis sampai paritas terbukti. Detail, pagar keselamatan,
  dan kriteria lanjut atau berhenti ada di `services/ops-go/README.md`.
  Pilot sudah diperkeras sampai siap promosi: Makefile rilis dengan
  checksum, template systemd timer shadow, skrip pasang dry-run default,
  dan checklist cutover plus rollback di README yang sama. Subcommand
  smoke deployment/render/perf dan restore-storage mode verifikasi juga
  sudah diporting dengan test termasuk fixture arsip `.tar.enc` asli;
  smoke Go sudah dibuktikan jalan melawan situs live dan build lokal,
  sedangkan paritas verify terhadap arsip production nyata masih
  menunggu shadow run di VPS. Cutover production sendiri tetap langkah
  operator di VPS, bukan otomatis dari repo.
- Pilot Rust dimulai di `services/shop-rs/` sebagai crate algoritma
  katalog (tag dan filter) dengan test paritas dan benchmark naif
  dibanding satu pemindaian. Crate ini belum terhubung ke aplikasi live
  dan sengaja di luar image production sampai syarat aktivasi berbasis
  benchmark di README crate terpenuhi. Perbaikan algoritma yang sama
  sudah diterapkan langsung di `src/lib/shop.ts`.
- Snapshot publik kini di-cache 60 detik di memori proses server
  (`src/lib/public-snapshot-cache.ts`): `getPublicSnapshot()` tidak lagi
  membaca empat query database pada setiap render. Semua mutasi portal yang
  mengubah etalase (produk, inventaris, POS, pengaturan toko) memanggil
  `invalidatePublicSnapshotCache()` supaya perubahan staf tidak menunggu TTL.
  Kuota publik tetap dipotong sebelum cache dibaca. Seperti rate limiter,
  cache ini mengasumsikan satu container; kalau replika ditambah, cache harus
  pindah ke tempat bersama. Dijaga `tests/public-snapshot-cache.test.ts`.
- Arsitektur polyglot resmi ditetapkan di
  `docs/agents/polyglot-architecture.md`: TypeScript tetap inti,
  Go untuk daemon/CLI operasional, Rust untuk komputasi CPU dan PDF,
  Python untuk AI/data. Pilot Python `services/ai-py/` sudah berjalan
  sebagai service FastAPI untuk draf deskripsi produk dengan label
  sumber AI/template dan fallback tanpa API key; belum dipanggil
  aplikasi Next.js dan belum menyentuh database.
- Loop engineering diterapkan dengan dua loop: Loop 1 audit read-only
  terjadwal tiap 6 jam (automation `aut_25ae8f8e9001UM8LaIscW7WN7d`,
  kedaluwarsa 2027-01-08; tick ikut menjalankan test pilot Go/Rust/Python
  bila disentuh commit terbaru) dan Loop 2 burn-down backlog yang diawasi
  manusia dengan maker dan checker terpisah serta gate sebagai verifier.
  Protokol, kondisi berhenti, dan larangan loop ada di
  `docs/agents/loop-engineering.md`. File workflow CI untuk pilot Go,
  Rust, dan Python (`ops-go.yml`, `shop-rs.yml`, `ai-py.yml`) sudah
  tracked di `.github/workflows/`.
- Roadmap marketplace disiapkan di `docs/produk/ROADMAP-MARKETPLACE.md`
  atas saran dosen owner. Statusnya draf menunggu keputusan owner atas
  delapan hal di akhir dokumen itu (model kurasi, komisi, gateway
  escrow, kebijakan retur, legalitas dan verifikasi penjual, kapasitas
  moderasi, dan urutan terhadap antrean fondasi). Marketplace pertama
  dibangun di atas Supabase yang ada; migrasi database bukan bagian
  dari program ini.
- Trade-in dinamis Fase 1 selesai: pilihan model dan basis taksiran
  halaman publik dan POS berasal dari katalog produk (harga acuan
  admin/sales), dengan mesin hitung murni di
  `src/lib/trade-in-pricing.ts` dan migration penyiapan kolom
  `20261209120000_trade_in_config.sql`. Fase 2 (toggle/override per
  model dan aturan JSON di halaman pengaturan) menunggu branch
  etalase-profesional selesai karena file action yang disentuhnya
  sedang berubah di sesi paralel. Rancangan di
  `docs/produk/trade-in-dinamis.md`.
- Cloudflare tahap 1 terimplementasi di kode: Turnstile di form masuk
  dengan verifikasi server fail-closed bila secret terpasang, CSP
  mengizinkan host widget, dan kunci tinggal diisi owner dari
  dashboard Cloudflare ke environment production lalu deploy ulang.
  Tahap berikutnya adalah R2 untuk backup off-site (N7), baru DNS
  proxied dan WAF setelah asal dikunci. Detail di
  `docs/operasional/CLOUDFLARE.md`.

## 2. Task aktif

### 2.1 UI/UX yang ditunda

| ID | Task | Alasan ditunda | Langkah berikutnya |
|---|---|---|---|
| U1 | Banner `BackendStatus` menyebabkan CLS 0.733-0.878 saat snapshot publik gagal | Selesai: overlay `fixed` yang bisa ditutup dipilih dan diterapkan; CLS lab `/id` dan `/en` 0.000 pada pengukuran 9 Desember 2026 | Tidak ada; verifikasi ulang bila banner berubah lagi |
| U2 | Footer bergeser intermiten di `/id/trade-in` (CLS 0.878-1.000 pada 2/3 run) | Selesai: trace Lighthouse menunjuk shell `<Suspense>` tanpa fallback yang terdorong konten yang menyusul. Trade-in kini membaca `?unit=` di server; katalog memakai fallback beruang cadangan. CLS 0 pada 2 run Lighthouse tiap halaman, 9 Desember 2026 | Tidak ada; telusuri lagi bila CLS muncul di halaman lain |
| U3 | Migrasi halaman portal ke komponen bersama selesai 20 Desember 2026: semua halaman portal kini memakai `NoticeBanner` bersama; `ModalShell` dipakai di `inventory`, `pos` (modal pelanggan), `products`, dan `staff` | Selesai: pengecualian disengaja, modal meja kerja `service` (bottom-sheet) dan modal invoice `pos` tetap inline dengan `useDialogFocus` halaman | Tidak ada; pertahankan dua pengecualian inline tersebut, jangan paksa ke `ModalShell` |
| U4 | Grafik omzet harian/bulanan di dashboard (D1-A) | Fitur baru dan perubahan UI | Owner pilih A (grafik), B (ubah PRD), atau C (tunda) |
| U5 | Laporan performa per teknisi dengan rata-rata durasi (D2-A) | Selesai 20 Desember 2026: kolom `completed_at` di migrasi `20261209130000_db_integrity.sql` bagian O (ledger `supabase/migrations-ledger.snapshot:63`) plus wiring aplikasi (schema Drizzle `completedAt`, mapper, stempel saat masuk `completed` di action live dan mode demo, laporan per teknisi di halaman reports) | Tidak ada; verifikasi ulang bila rumus laporan berubah |
| U6 | Foto resmi Oppo Reno 12 Pro 5G dan Samsung Galaxy S24 | Aset resmi belum tersedia | Owner/staf unggah lewat Master Produk atau Etalase & Harga |
| U7 | Copy peringatan link pembayaran di `/payment` dan `/terms` | Selesai: copy final sudah dipakai di `/payment` dan `/terms` (ID/EN) | Tidak ada; ubah hanya bila owner ingin mengganti nada |
| U8 | Tambah unit/IMEI untuk model katalog yang belum punya stok | IMEI asli belum diberikan | Owner beri IMEI asli, staf registrasi lewat inventaris |

### 2.2 Fitur dan perubahan perilaku

| ID | Task | Blocker |
|---|---|---|
| F1 | Aktor audit wajib pada tulis langsung (D3) | Selesai di kode: fallback `auth.uid()` (D3 opsi A, bagian N) di migrasi `20261209130000_db_integrity.sql`, tercatat terapan di `supabase/migrations-ledger.snapshot:63`; verifikasi perilaku di staging tetap di N1 |
| F2 | Aturan integritas DB bagian A-L | Selesai di kode: bagian A-L di migrasi `20261209130000_db_integrity.sql` (sebelumnya draf di `docs/operasional/migrations-proposed/`), tercatat terapan di `supabase/migrations-ledger.snapshot:63`; verifikasi staging tetap di N1 |
| F3 | Aturan harga jual minimal sama dengan modal (bagian M) | Selesai di kode: bagian M (`selling_price >= purchase_cost`, harga impas tetap boleh) di migrasi `20261209130000_db_integrity.sql`, tercatat terapan di `supabase/migrations-ledger.snapshot:63`; sisa hanya konfirmasi owner bahwa loss leader tidak diizinkan |
| F4 | Urutan penerapan D3, D2, lalu A-L | Selesai di kode: D3 (bagian N), kolom D2 (bagian O), dan A-M diterapkan sekaligus dalam migrasi `20261209130000_db_integrity.sql` (ledger `supabase/migrations-ledger.snapshot:63`); verifikasi staging tetap di N1, wiring aplikasi D2 tetap di U5 |
| F5 | Tampilkan biaya servis di tracking publik | Keputusan privasi; tracking sekarang hanya status, model, akhir IMEI, garansi, dan waktu |
| F6 | Batasi sales hanya ke harga acuan dan foto etalase | Keputusan produk; kalau admin-only, perlu perubahan kode dan migrasi |
| F7 | Audit harga/stok dan guard kolom sales lainnya | Belum ada keputusan; terkait migrasi A-L |

### 2.3 Task non-UI

| ID | Task | Status dan blocker |
|---|---|---|
| N1 | Verifikasi DB-level di staging/lokal | CI PostgreSQL polos dan 6 test RLS lulus (run `40700897417`, 40/40). Verifikasi lokal 20 Des 2026 dengan container PostgreSQL sekali pakai (cara kanonis `database-tests.yml`): 41/41 migrasi terap dan 41 test DB kanonis lulus. Supabase staging tetap belum diuji (tidak ada file `.env` staging atau Supabase CLI di environment ini). Jalankan `DATABASE_URL=<staging> bun run test`, jangan production |
| N3 | E2E Playwright tiga kali hijau | Paket Playwright tidak terpasang, tidak ada backend live. Butuh Supabase/PostgreSQL lokal sekali pakai |
| N4 | Audit dependensi lanjutan | `@sentry/nextjs` 11.11.0 menutup advisory `glob`; `typescript-eslint` transitive diperbarui 8.71.2 → 8.73.0 melalui rentang kompatibel dan menutup advisory `minimatch`. `bun audit --production` bersih. Audit penuh kini hanya melaporkan `esbuild@0.18.20` moderat melalui loader deprecated milik `drizzle-kit@0.31.11`; versi aman `esbuild` lain juga ada di graph. Hindari override lintas major; tinjau lagi saat upstream Drizzle menghapus loader tersebut |
| N5 | Update dependensi tertunda | `next`/`eslint-config-next` 16.5.3, Sentry 11.28.0, postgres 4.3.0, supabase-js 2.120.1 (Des 2026, gates penuh hijau). PR Dependabot #125 (`google/osv-scanner-action` 2.7.0), #126 (`next`/`eslint-config-next` 16.5.3), dan #127 (`ai` 7.0.142) sudah merged ke `main` dengan check `verify` dan `security` hijau; branch head dependabot masing-masing sudah terhapus (remote hanya `main`). Runtime CI/Docker Node 24 + Bun 1.5.0; server tetap Node (test runner node:test), Bun tetap package manager/task runner. Sengaja tidak naik: eslint 10 dan TypeScript 7 (major), `ai` tetap 7.0.142 (dev, khusus contoh). Kandidat lain tetap ditunda bila butuh major atau belum cukup matang |
| N6 | Branch protection `main` | Aktif, diperiksa ulang 21 Des 2026: `strict=true` atas konteks `verify`, `security`, `database-tests`; wajib PR dengan `required_approving_review_count=0`, `dismiss_stale_reviews=true`, `require_code_owner_reviews=false`; `required_conversation_resolution=true`; force-push dan penghapusan branch dilarang; `enforce_admins=false` agar maintainer solo tidak terkunci (admin tetap bisa bypass jalur perlindungan bila mendesak, tetapi alur normal tetap lewat PR dan required check); per 21 Des 2026 remote hanya `main` dan PR terbuka nol |
| N15 | Insiden 503 pooler `ClientRead` macet (16 Nov dan 2 Des 2026) | 16 Nov: 16 backend diterminasi + restart. 2 Des: 15 backend berumur 2 hari 6 jam; pool transaction penuh sehingga reaper terjadwal gagal konek lewat 6543 dan situs 503 selama 53,9 jam. Pulih dengan terminasi lewat mode session 5432 + restart container. Reaper diperbaiki: coba `REAPER_DATABASE_URL`, mode session 5432, lalu 6543; hitung+terminasi dalam satu koneksi; ambang 5 menit; dipasang ulang di host. Healthcheck Coolify sudah `/api/health/live`. Image `sha-74ef73c` sudah jalan sejak 3 Des 2026 (pin `0ada80c`), memuat `getPoolStats`, security headers, dan `maxDuration`. Panduan: `docs/operasional/INCIDENT-503-POOLER.md`. Sisa: pasang ulang skrip watchdog hasil perbaikan token Telegram ke host (token Telegram kini lewat stdin `curl --config -`, tidak lagi menjadi argumen proses/argv; commit `412eb06`, regresi di `tests/watchdog-durability.test.ts`); verifikasi deployment di VPS berada di workstream terpisah dan tidak diklaim selesai di dokumen ini. Per 21 Des 2026 `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` di `/root/.atcell-watchdog.env` keduanya kosong, jadi notifikasi watchdog inert |
| N16 | Error produksi Sentry `KP-1` (`57014` dari `GET /api/health/ready`) | Selesai 2 Des 2026: `postgres` dinaikkan ke 4.1.1 (pin eksak) dan `max_pipeline: 1` + `query_timeout: 15` ditambahkan di `src/db/client.ts`. Driver 4.x memuat tipe di pool, jadi `fetchArrayTypes()` tidak lagi menjadi unhandled rejection saat `statement_timeout` 8 detik terpicu. Gate penuh lulus (887 test, tsc, lint, build). `text[]` pada `getPublicInventory` tetap terbaca sebagai array tanpa normalisasi manual |
| N7 | Backup off-site dan backup objek Storage | Blocker kode `pg_restore` di sisi off-site sudah diperbaiki (`scripts/backup-offsite.sh`: bila host tanpa `pg_restore`, bukti isi arsip dijalankan di container `postgres:17-alpine` dengan mount read-only, enkripsi tetap di host; regresi di `tests/backup-offsite.test.ts`). Per 21 Des 2026 skrip backup/restore/storage di host sudah disinkronkan ke `origin/main` dan backup malam, restore drill, serta standby sync keluar 0 (sinkronisasi ini bisa drift lagi, periksa ulang sebelum mengandalkan). Backup off-site tetap belum terkonfigurasi: tidak ada passphrase dan tidak ada tujuan upload. Tooling backup Storage sudah terpasang tetapi belum pernah jalan karena `STORAGE_*` dan passphrase belum disetel. Sisa tetap milik owner: passphrase file, `rclone`/endpoint upload, dan bukti restore off-site. Lihat `operasional/DEPLOYMENT-REDUNDANCY.md` |
| N8 | Isolasi preview Vercel dari database production | Selesai 2 Des 2026: `DATABASE_URL`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, dan `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` kini hanya menargetkan environment production. Preview memakai mode demo lokal, jadi tidak bisa lagi memenuhi pool production. Preview yang butuh data nyata harus memakai project Supabase terpisah |
| N9 | Pastikan proxy menimpa `X-Forwarded-Host` | Terverifikasi dari config VPS 20 Des 2026: tidak ada flag `forwardedHeaders` (`insecure`/`trustedIPs`) di `/data/coolify/proxy/docker-compose.yml`, `dynamic/*.yaml`, maupun label Traefik container KP; satu-satunya `insecure` adalah `--api.insecure=false` (API dashboard). Default Traefik v3.6 (`insecure=false`, `trustedIPs` kosong) membersihkan lalu menulis ulang `X-Forwarded-Host` dan `X-Forwarded-For` dari koneksi dan Host asli. Belum diuji echo empiris; set flag eksplisit bila proxy disentuh owner |
| N10 | Keputusan exclusion angka lab Lighthouse | Menunggu owner; angka jaringan nyata sudah baik |
| N12 | Arsipkan atau koreksi `docs/3.4 Perancangan Database At Cell.docx` | Diperiksa ulang: berkas lokal tersebut sudah tidak ada di working tree. Bila muncul lagi, berkas tetap gitignored lewat aturan `/docs/*.docx` di `.gitignore` dan tidak ikut repo. Perancangan database sudah tercakup di `src/db/schema.ts`, `supabase/migrations/`, dan `docs/operasional/DB-INTEGRITY.md` |
| N13 | Perbaiki urutan `lower()` dan `regexp_replace` di `handle_new_user` | Migrasi `20261122101041_fix_handle_new_user_lower_order.sql` memperbaiki trigger dan fallback format username; tercatat terapan di production per `supabase/migrations-ledger.snapshot:61`. Verifikasi lokal 20 Des 2026 (container PostgreSQL sekali pakai): 7 kasus trigger lolos (email/username huruf besar menjadi huruf kecil, fallback UUID untuk nama pendek/kosong dan konflik username, konflik ganda menaikkan `USERNAME_FALLBACK_CONFLICT`). Tidak mengubah username akun lama otomatis; sisa hanya verifikasi staging bila owner mau |
| N14 | Validasi lead rate limit `cred-user` | Terverifikasi dari observasi VPS 20 Des 2026: tepat 1 container KP (`:0ada80c`, healthy) dengan 1 proses `next-server`, jadi asumsi limiter in-memory satu proses berlaku saat ini; `forwardedHeaders` tidak di-set sehingga default Traefik (lihat N9) berlaku dan aplikasi mengambil entri terakhir XFF; tidak ada WAF atau edge throttle, limiter aplikasi adalah satu-satunya lapisan. Pin image tertinggal: isi `74ef73c` (2 Des 2026, `next-server` v16.4.6) vs HEAD lokal `08488f1` (20 Des 2026), 525 commit HEAD tak terjangkau dari pin `0ada80c` (merge-base `db62df7`, bukan ancestor linear). Tinjau ulang bila replika ditambah |
| N17 | Sisa audit council (tstack) dan security-audit run-4 (Des 2026) | Council 3 putaran selesai dan diperbaiki (race admin terakhir, snapshot joiner, dbBatch, double-submit, Turnstile fail-open template, tracking server-prop, tema cookie). Security-audit run-4 selesai di `~/security-audit-skill/KP/run-4/` (40 unit, 0 confirmed source-only, 13 needs_validation, 1 rejected): fix source sudah diterapkan untuk guard host shell (userinfo), scrub breadcrumb telemetri, re-assert caller admin dalam transaksi, normalisasi path proxy, deadline antrean dbBatch, dekode penuh upload, dan pin SHA action Docker+CI. Ditunda sebagai tindakan owner/staging: (1) migrasi technician terapan di production: 20261220120000_technician_rls_narrowing (sesudah fix sintaks tx_read), 20261220130000_dummy_catalogue_per_brand, dan 20261221120000_technician_units_role_guard tercatat terapan di supabase/migrations-ledger.snapshot dan docs/operasional/DEPLOYMENT-REDUNDANCY.md; verifikasi DB lokal 20 Des 2026: 41+ migrasi terap bersih di container sekali pakai, test DB kanonis lulus, dan perilaku narrowing terverifikasi matriks peran; (2) pencabutan sesi pasca-reset sandi pelanggan sudah best-effort memanggil endpoint admin logout per-user (auth-js 2.118 tidak mengeksposnya), verifikasi perilaku di staging masih tersisa; (3) captcha Supabase Auth di dashboard untuk menutup grant GoTrue langsung; (4) aktivasi `atcell_app` + verifikasi `current_user` di production; (5) validasi intent launcher Android SELESAI: override `getUrlForIntent` membatasi intent data ke hostName TWA, terverifikasi di emulator (intent host asing ditolak, host resmi diterima); (6) pisah `StoreProvider` penuh untuk rute publik non-interaktif (ukur bundle dulu); (7) pin digest base image Dockerfile SAAT INI SELESAI untuk node:24-bookworm-slim dan oven/bun:1.5.0 (digest manifest list, terverifikasi docker build lokal); (8) `global-not-found` sengaja tetap statis tanpa cookie tema. Migrasi RLS technician `20261220120000_technician_rls_narrowing` dan penjaga `20261221120000_technician_units_role_guard` (PR #180) sudah diterapkan ke production per 21 Des 2026 |

- Draf migrasi dari Supabase ke PostgreSQL dan storage di VPS disiapkan
  di `docs/operasional/MIGRASI-POSTGRES-VPS.md` dan sudah dinilai tujuh
  agen. Sintesisnya: belum migrasi sekarang. Dua belas gerbang wajib
  (bukti restore off-site N7, staging N1, fix N13, schema beku lewat
  keputusan D1-D4/M, RPO tertulis, memori terukur, security group dan
  konfigurasi DB di repo, role terpisah, runbook disk penuh, pager
  watchdog hidup, ekonomi jujur, dan rehearsal dengan titik balik)
  harus lolos dulu; bila kelak dijalankan, bentuk yang direkomendasikan
  adalah PostgreSQL polos + auth di Next.js + berkas lokal, bertahap,
  bukan self-host stack Supabase di VPS 2 GB. Cloudflare dinilai layak
  terbatas (R2 untuk backup off-site lebih dulu), dan UI dinilai cukup
  dengan Tailwind + shadcn bertahap tanpa design system kedua.

## 3. Keputusan owner

**Koreksi 20 Des 2026:** D3 opsi A (fallback `auth.uid()`), aturan A-M, dan kolom jalur data D2 (`completed_at`) sudah terap via migrasi `20261209130000_db_integrity.sql` (ledger `supabase/migrations-ledger.snapshot:63`). Keputusan yang tersisa hanya D1 (U4), konfirmasi loss leader (F3), F5, F6 lingkup produk, dan wiring aplikasi D2 (U5). Verifikasi staging tetap di N1.

### D1: grafik omzet

Dashboard sekarang hanya menampilkan total omzet, jumlah transaksi, tiket
aktif, dan stok rendah. PRD meminta grafik harian/bulanan.

- **A. Bangun grafik 30 hari tanpa library baru.** Agregasi
  `transactions.final_payment` per hari, kecuali `is_demo`, render SVG atau
  batang CSS. Perlu test agregasi, empty state, dan screenshot mobile 320px.
- **B. Ubah PRD menjadi ringkasan total.** Paling murah dan jujur pada
  perilaku sekarang.
- **C. Tunda.** Catat sampai ada kebutuhan operasional.

Rekomendasi: B kalau dashboard tidak dipakai melihat tren, A kalau tren
mingguan/bulanan benar-benar dipakai. Jangan menambah library chart.

### D2: laporan per teknisi

Halaman laporan sekarang menghitung agregat global. `service_tickets` sudah
punya `technician_id`, tetapi belum punya `completed_at`, dan `updated_at`
tidak bisa dipakai sebagai waktu selesai.

- **A. Tambah `completed_at`, backfill dari audit, agregasi per teknisi.**
  Isi saat status masuk `completed`, bukan `picked_up`.
- **B. Hitung dari `service_ticket_audit` tanpa kolom baru.** Lebih rapuh dan
  bergantung pada kelengkapan audit lama.
- **C. Ubah FR-D-03 dan PRD menjadi laporan global.**

Rekomendasi: A kalau laporan dipakai untuk beban kerja atau SLA, C kalau
tidak. Hindari B kecuali migrasi schema ditolak.

### D3: aktor audit pada tulis langsung

`private.current_actor_id()` hanya membaca `atcell.actor_id` yang diisi Server
Action. Policy RLS masih mengizinkan staf update `inventory_units` dan
`service_tickets` langsung, sehingga `actor_id` bisa NULL.

- **A. Fallback ke `auth.uid()`.** Kecil, tidak mencabut akses, menutup celah
  audit utama. `service_role` dan `psql` tetap NULL.
- **B. Cabut update langsung, paksa lewat Server Action.** Batas tulis paling
  kuat, tetapi berisiko memutus PostgREST/realtime.
- **C. Ubah NFR-07 menjadi "mutasi lewat Server Action".** Cepat, celah audit
  tetap ada.

Rekomendasi: A sebagai langkah pertama, B hanya kalau semua tulis langsung
ingin ditutup.

### D4: urutan penerapan

1. Owner memutuskan D1, D2, D3, dan bagian M.
2. Kalau D3 disetujui, terapkan migrasi aktor audit lebih dulu.
3. Kalau D2 disetujui, terapkan `completed_at` dan backfill.
4. Terapkan aturan bisnis A-L dari `docs/operasional/migrations-proposed/` secara terpisah.
5. Bagian M hanya kalau loss leader dilarang.
6. Setelah setiap migrasi, jalankan `operasional/DB-INTEGRITY.md` dan catat hasilnya.

### M: harga jual di atas modal

`selling_price >= purchase_cost`. Rekomendasi: setujui untuk mencegah jual di
bawah modal, kecuali toko sengaja memakai loss leader. Harga impas tetap
diizinkan.

### D5: driver `postgres` untuk KP-1

Selesai 2 Des 2026 dengan opsi A. Sentry `KP-1` (`57014`, culprit
`GET /api/health/ready`) berasal dari `postgres` 3.4.9, bukan dari kode repo.
`fetchArrayTypes()` mengirim query internal `pg_type` dari `ReadyForQuery`
tanpa `await` atau `catch`, sehingga `statement_timeout` 8 detik menjadi
unhandled rejection. Reproduksi lokal dengan server PostgreSQL tiruan:
`fetch_types: true` menghasilkan 1 unhandled rejection, `fetch_types: false`
menghasilkan 0. `postgres` 4.1.1 memindahkan pemuatan tipe ke pool, jadi bug
ini tidak ada di 4.x.

Yang diterapkan:

- `postgres` dipin eksak `4.1.1` di `package.json`.
- `max_pipeline: 1` di `buildDb()`. Supavisor di port 6543 macet kalau
  beberapa query dikirim bersamaan dalam satu socket; ini pertahanan yang
  tidak bergantung pada versi pooler.
- `query_timeout: 15` di `buildDb()`. `statement_timeout` hanya bekerja kalau
  server masih bicara. Query yang dikirim tapi tidak pernah dibalas kini
  ditolak dengan `QUERY_TIMEOUT` setelah 15 detik, lalu pool connect lagi.
- `tests/db-client-transaction-guard.test.ts` mengunci tiga opsi itu.

Catatan: opsi B (`fetch_types: false`) tidak dipakai karena `text[]` pada
`getPublicInventory` akan berhenti terbaca sebagai array.

## 4. Tindakan owner di luar kode

1. Sentry: `SENTRY_DSN` production sudah terisi DSN nyata di Coolify
   (terverifikasi 21 Des 2026). `SENTRY_AUTH_TOKEN` belum disetel; isi
   bila perlu upload source map atau release. OAuth MCP Sentry kedaluwarsa 15 Nov 2026 (access token
   401, refresh `invalid_grant`), jadi jalankan `opencode mcp auth sentry` dari
   terminal yang bisa membuka browser. Scope yang diminta mencakup tulis
   (`project:write team:write event:write alerts:write`); jangan setujui kalau
   hanya butuh baca. Tanpa OAuth, issue yang punya share ID masih bisa dibaca
   read-only lewat
   `https://sentry.io/api/0/organizations/personal-x1b/shared/issues/<share_id>/`.
2. Backup off-site: per 21 Des 2026 skrip backup/restore/storage di host
   sudah disinkronkan ke `origin/main` dan backup malam, restore drill,
   serta standby sync keluar 0 (bisa drift lagi, periksa ulang). Off-site
   tetap belum terkonfigurasi: buat passphrase, pasang `rclone` atau
   endpoint HTTP PUT, jalankan `atcell-offsite` manual, lalu buktikan
   restore dari salinan off-site. Pastikan `docker` terjangkau PATH cron
   wrapper (verifikasi isi arsip berjalan di container
   `postgres:17-alpine`; lihat `operasional/DEPLOYMENT-REDUNDANCY.md`).
3. Tooling backup Storage sudah terpasang di host tetapi belum pernah
   jalan karena `STORAGE_*` dan passphrase belum disetel (per 21 Des
   2026). Isi `STORAGE_*` di environment aplikasi, buat passphrase,
   jalankan backup Storage, lalu `restore:storage-drill` satu kali.
4. Buat DNS `coolify.atcell.my.id` (per 21 Des 2026 belum ada). Panel
   publik lewat hostname `sslip.io` mengembalikan 503 karena
   `instance_settings.fqdn` sudah NULL; panel saat ini hanya lewat
   jaringan Docker atau SSH tunnel.
5. Arahkan preview Vercel ke project Supabase terpisah, lalu cabut
   `DATABASE_URL` dan `SUPABASE_SECRET_KEY` production dari preview.
6. Selesai diverifikasi dari config 20 Des 2026 (lihat N9/N14): Traefik
   default membersihkan dan menulis ulang `X-Forwarded-Host` dan
   `X-Forwarded-For`. Sisa owner: set `forwardedHeaders` eksplisit bila
   proxy disentuh.
7. Selesai dilaporkan 20 Des 2026 (lihat N14): 1 container, 1 proses
   `next-server`, tanpa WAF. Sisa owner: deploy ulang image dari pin
   yang tertinggal dan tinjau asumsi satu proses bila replika ditambah.

## 5. Data bisnis

Angka per 24 Oktober 2026, bukan tebakan:

- Katalog berisi 25 produk aktif, 5 model per merek.
- Stok tersedia 7 unit asli dari 10 unit asli. 4 unit demo bertanda `is_demo`
  tidak dihitung.
- Angka demo di atas adalah potret 24 Okt 2026 dan belum mencakup unit
  contoh `is_demo=true` dari migrasi katalog contoh yang sudah diterapkan
  ke production. Unit contoh tidak tampil di etalase publik; hitung ulang
  jumlah demo sebelum angka ini dipakai untuk keputusan.
- `v_public_inventory` memuat 7 baris dari 25 model. Menambah unit, bukan
  menambah baris katalog, adalah cara memperluas etalase.
- Oppo Reno 12 Pro 5G dan Samsung Galaxy S24 masih memakai fallback logo.

## 6. Urutan kerja yang disarankan

1. Selesaikan keputusan D1-D4 dan M.
2. Perbaiki N13 karena bug trigger bisa menggagalkan pembuatan akun.
3. Verifikasi N1 di staging/lokal, lalu N3 kalau Playwright disetujui.
4. Kerjakan N7, N8, N9, dan N14 bersama owner karena semuanya menyentuh
   deployment.
5. Jangan mengubah UI, copy, route, atau schema tanpa persetujuan owner.
