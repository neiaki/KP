<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# At Cell — Toko HP Serpong

Web toko handphone "At Cell" (Paku Jaya, Serpong Utara): etalase publik ID/EN
plus portal operasional staf. Stack: Next.js 16.4.2 App Router, React 19,
TypeScript strict, Tailwind CSS v4, Drizzle ORM, Supabase Auth/Postgres/Storage.

Dua mode berjalan berdampingan:

- **Live**: `NODE_ENV=production` atau Supabase publik terkonfigurasi
  (`NEXT_PUBLIC_SUPABASE_URL` + publishable/anon key; predikat tunggal
  `isSupabaseConfigured` di `src/lib/supabase/config.ts`). Data lewat
  Server Action, Drizzle, Supabase, RLS, dan Auth.
- **Demo lokal**: tanpa env Supabase memakai `src/lib/mock-data.ts` dan
  `localStorage`. Jangan menganggap Supabase tersambung hanya karena dependency
  tersedia; cek env dan `/api/health/ready`.

PRD di `docs/produk/PRD-AtCell.md`; runbook deployment di
`docs/operasional/DEPLOYMENT-REDUNDANCY.md`. Peta modul dan sumber kebenaran per area ada di
`docs/agents/project-map.md`; backlog multi-sesi di `docs/STATUS.md`.

## Perintah

- `bun run dev` — Turbopack, `http://localhost:3000/id`
- `bun run build` — `next build --webpack`; wajib lolos. Jangan mengganti ke
  Turbopack tanpa alasan dan pengukuran.
- `bunx tsc --noEmit` — wajib bersih (typecheck)
- `bun run lint` — ESLint; wajib bersih, jangan menambah warning/error baru
- `bun run test` — Node 22 `node --experimental-strip-types --test tests/*.test.ts`
- Satu test: `node --experimental-strip-types --test tests/<nama>.test.ts`
- `bun run start` — menjalankan hasil build lokal
- `bun run smoke:render` — render 8 halaman publik terhadap build lokal,
  termasuk asersi negatif markup terlihat (tidak ada IMEI utuh 15 digit dan
  tidak ada `purchase_cost`; isi `<script>` dan atribut placeholder contoh
  sengaja dibuang dari pemeriksaan itu)
- `bun run smoke:deployment -- <url>` — cek health deployment
- `bun run perf` — Lighthouse median 3 run per halaman terhadap build lokal
  (port 3210); angka lab di lingkungan tanpa database adalah artefak jalur
  gagal snapshot, bukan bukti produksi
- `bun audit` — gate CI di `.github/workflows/security.yml` (production
  moderate ke atas menggagalkan job; temuan dev-only dipantau OSV).
  `bun audit fix` hanya bila diff `bun.lock` kecil dan gate penuh tetap
  hijau sesudahnya.
- Pilot polyglot: `make -C services/ops-go check` (Go),
  `make -C services/shop-rs check` (Rust), `make -C services/ai-py test`
  (Python). Ketiganya shadow; lihat bagian Polyglot di bawah.

Urutan gates CI: `test` → `tsc` → `lint` → `build` (lihat
`.github/workflows/ci.yml`). Test database opt-in lewat `DATABASE_URL`; tanpa
itu suite terkait skip, bukan gagal. Jangan menganggap `bun run test` lokal
setara dengan `database-tests.yml`.

- Banyak test adalah **wiring test atas teks sumber** (membaca berkas lalu
  mencocokkan regex impor, nama variabel, atau baris pertama `"use client"`).
  Mengubah nama/impor bisa mematahkan test yang perilakunya benar. Jalankan
  berkas test terkait sebelum menyimpulkan regresi, dan perbarui test hanya
  bila kontraknya memang berubah dengan sengaja.
- Pilot polyglot di `services/ops-go` (Go), `services/shop-rs` (Rust), dan
  `services/ai-py` (Python) adalah shadow yang belum terhubung ke aplikasi
  production. Gate dan aturan promosinya ada di
  `docs/agents/loop-engineering.md` dan README masing-masing; jangan
  memanggilnya dari aplikasi Next tanpa jalur promosi di dokumen itu.

## Polyglot (Go / Rust / Python di tepi sistem)

Keputusan arsitektur: repo ini **polyglot yang disengaja** — tiap bahasa
menangani pekerjaan yang memang menjadi keunggulannya. Sumber kebenaran
lengkap ada di `docs/agents/polyglot-architecture.md`; ringkasannya:

- **Inti tetap TypeScript/Next.js**: UI, routing, Server Actions, auth, POS
  dengan kunci `FOR UPDATE`, IMEI, RLS, dan transaksi uang/stok tidak dipecah
  ke bahasa lain. Service tepi tidak menulis ke tabel inti dan tidak memegang
  `service_role`.
- **Go** (`services/ops-go/`): daemon/CLI operasional satu binary statis —
  watchdog, reaper, smoke, verifikasi restore. Skrip shell tetap kanonis
  sampai paritas output terbukti berdampingan; promosi adalah keputusan
  terpisah.
- **Rust** (`services/shop-rs/`): hanya komputasi CPU yang terukur —
  cermin algoritma tag/filter katalog. Belum diikat ke production karena
  pekerjaan saat ini orde milidetik; aktifkan berdasarkan benchmark, bukan
  harapan. Kandidat berikutnya: PDF dokumen via Typst, Meilisearch bila
  katalog membesar.
- **Python** (`services/ai-py/`): AI dan data — draf deskripsi produk dengan
  fallback template, tanpa akses database; keputusan memakai hasilnya tetap
  di Next.js dan manusia. Pekerjaan data/OCR masa depan masuk lewat sini.
- Kontrak antar-service adalah **HTTP/API, bukan database bersama**. Setiap
  service tepi wajib punya jalur fallback tanpa dia (toko tetap berjalan bila
  service mati). Tiap service membawa test dan target `make` sendiri.
  Bahasa baru hanya untuk pekerjaan nyata baru — menulis ulang pekerjaan
  yang sama persis dengan bahasa lama adalah biaya permanen tanpa manfaat.

## Struktur

- `src/app/(public)/[locale]/` — landing, `catalog/`, `tracking/` (`?ticket=`),
  `trade-in/`, `about/`, `contact/`, `customer-service/`, `login/`, `payment/`,
  `shipping/`, `terms/`, `warranty/`
- `src/app/(portal)/portal/` — dashboard, pos, inventory, service, products,
  listing, customers, staff, settings, reports, account
- `src/app/api/` — `health/live`, `health/ready`, `reviews`
- `src/lib/actions/` — Server Action per domain. `_helpers.ts` berisi
  `requireRole`, `requireWriteAccess`, dan aktor audit; file helper tanpa
  `"use server"` tidak boleh diekspos sebagai action.
- `src/db/` — `schema.ts` (cermin Drizzle) dan `client.ts` (koneksi `postgres`
  langsung ke `DATABASE_URL`)
- `src/proxy.ts` — nonce CSP, refresh sesi Supabase, guard `/portal`, rewrite
  subdomain `login.`/`portal.`, redirect `/` ke `/id`
- `src/lib/store.ts` — hook `useAtCellStore` + `liveBackendEnabled`;
  `src/context/store-context.tsx` menyediakan `StoreProvider`
- `src/app/fonts/` + `src/components/root-shell.tsx` — font lokal via
  `next/font/local`; dua root layout memakai `RootProviders`
- `supabase/migrations/` — migration SQL canonical, diterapkan berurutan
  menurut nama file. `supabase/drizzle-generated/` hanya artefak referensi.
- `scripts/` — backup, restore, smoke, watchdog; `Dockerfile.coolify` hanya
  menarik image GHCR, build sebenarnya di GitHub Actions.

## Aturan data & logika

- **Koneksi Drizzle melewati RLS.** RLS adalah lapisan pertahanan, bukan guard
  utama Server Action. Setiap action mutasi wajib memanggil
  `requireWriteAccess()` lebih dulu, lalu `requireRole([...])`, baru query.
  Jangan pernah menerima peran, harga, atau status otorisasi dari client.
- Mode live hanya dari `liveBackendEnabled` di `src/lib/store.ts`. Jangan
  membaca env Supabase terpisah di komponen; dua pembacaan bisa menyimpang dan
  membuat UI demo memanggil action live.
- Rumus mode live disalin persis di tiga tempat (`store.ts`, `root-shell.tsx`,
  `public-settings-server.ts`). Ubah ketiganya bersamaan atau jangan sama
  sekali: `VERCEL_ENV` tidak terlihat dari bundle client, jadi rumus yang
  berkonsultasi dengan identitas deployment akan menyimpang antara server
  dan hidrasi browser.
- IMEI wajib **tepat 15 digit angka** (`/^\d{15}$/`) dan dicek duplikat ke
  `inventoryUnits`; berlaku di registrasi inventaris, POS, dan trade-in.
- `executePosSale` mengambil harga dari baris `inventory_units`, mengunci unit
  dengan `FOR UPDATE`, dan menolak status selain `available`. Jangan
  melonggarkan tanpa persetujuan (anti double-sell dan anti price tampering).
- Kode tiket servis `SRV-YYYYMMDD-XXXXXXXX` (8 karakter base32 tanpa `I`, `L`,
  `O`, `U`) dibuat action `createTicket` untuk live (kode dari trigger SQL
  `generate_ticket_code()`) atau `generateTicketSuffix()` di jalur demo
  (`src/lib/store-demo.ts`). Trigger selalu menimpa kode/nomor dari
  pemanggil kecuali inserter adalah owner `postgres` (sejak
  `20261211120000`); jangan kembalikan early-return yang menghormati kode
  dari client. Alur status: `received → diagnosing →
  waiting_approval → in_progress → testing → completed → picked_up`
  (+ `cancelled`).
- Konstanta contoh tiket ada di `src/lib/ticket-code.ts`, modul daun tanpa
  import. Komponen client jangan mengimpor `TICKET_CODE_EXAMPLE` dari
  `validations.ts`: modul itu menarik Zod ke bundle semua rute.
  `validations.ts` hanya mengexport ulang untuk pengimpor server dan test.
- Tipe domain di `src/types/index.ts`. Produk punya `official_images` (unit
  baru) dan `second_images` (unit second); `image_url` hanya fallback. Format
  uang selalu `formatIDR`; jangan hardcode harga di komponen.
- `dbBatch` memakai deadline per langkah 10 detik, sementara
  `statement_timeout` PostgreSQL default 8 detik. Keterlambatan pembatalan
  query adalah masalah ketersediaan, bukan pelanggaran batas kepercayaan. Baca
  `src/db/client.ts` sebelum mengubah timeout, pool, atau urutan batch.
- Rate limit in-memory (`src/lib/rate-limit.ts`) hidup per proses dan
  mengasumsikan satu container. Kalau replika ditambah, pindahkan ke limiter
  bersama (Traefik/Redis); jangan menaikkan `MAX_BUCKETS` tanpa memahami
  eviction.
- Auth: login memakai username (bukan email); pelanggan dengan nomor valid
  juga dicocokkan nomornya. Signup mandiri hanya membuat peran `customer`
  (dipaksa trigger `handle_new_user`); staf dibuat lewat invite Admin. Client
  `service_role` hanya boleh diimpor dari modul server yang sempit.
- Storage: `product-images` publik; `service-photos` dan `trade-in-photos`
  privat dengan signed URL 600 detik. `signPhotoPaths` hanya menandatangani
  path yang terpakai di data atau folder staf pemanggil. Bucket baru wajib
  punya policy dan migration. Sejak `20261211120000` aturan folder yang sama
  ditegakkan policy `storage.objects` (tulis/hapus hanya folder profil
  sendiri; baca folder sendiri atau path yang terpasang di `photo_urls`);
  jangan melonggarkan policy untuk memperbaiki jalur aplikasi — perbaiki
  action-nya.
- Schema production dimulai dari migration SQL canonical. Jangan mengedit
  migration yang sudah diterapkan; buat file bertimestamp baru. `drizzle-kit
  generate` hanya untuk artefak referensi, jangan dijalankan ke production.
  Migration baru wajib disebut di runbook `DEPLOYMENT-REDUNDANCY.md` dan
  `supabase/RUN-ALL-PENDING.sql` wajib diregenerasi; keduanya dijaga test
  (`deployment-runbook`, `run-all-pending`), bukan konvensi lisan.
- Snapshot publik (`storeSettings`, produk, unit available, dan peta gambar)
  di-cache 60 detik di memori proses server
  (`src/lib/public-snapshot-cache.ts`), sama seperti rate limiter yang
  mengasumsikan satu container. Mutasi produk, inventaris, POS, dan
  pengaturan **wajib** memanggil `invalidatePublicSnapshotCache()`; hasil
  kosong dari kegagalan database tidak di-cache.
- Halaman publik non-interaktif adalah Server Component dengan data dari
  `getServerPublicSnapshot()` sebagai prop (`src/lib/public-settings-server.ts`);
  interaksi menjadi island client kecil (`WaCta`, form, `TicketTrackForm`).
  Jangan kembalikan halaman itu ke `useStore` hanya untuk membaca
  pengaturan. Konsekuensinya di mode demo halaman server menampilkan data
  awal contoh, bukan editan localStorage portal demo.

- SQL mentah hanya sebagai parameter terikat. Nama tabel/identifier hanya
  dari konstanta hardcoded (`sql.identifier` + daftar `BAHAN_FOTO` di
  `storage.ts`), tidak pernah dari input. Pencarian teks publik memakai
  `strpos(lower(...)) > 0`, bukan `ILIKE` pola dari input, supaya `%`/`_`
  pemanggil tidak berfungsi sebagai wildcard.
- Fetch server keluar (Google Places, Turnstile siteverify) wajib timeout
  (`AbortSignal.timeout`) dan URL konstan; secret tidak pernah ikut log atau
  respons. Satu-satunya `dangerouslySetInnerHTML` adalah JSON-LD dan wajib
  melewati `escapeJsonLd`.
- Harga trade-in POS (`offeredPrice`) adalah input penilaian sales yang
  disengaja, dibatasi server hanya sampai harga unit; risiko insider ini
  diterima sampai Fase 2 trade-in dinamis (kolom konfigurasi di
  `20261209120000`). Jangan diam-diam menggantinya dengan hitungan server
  sebelum migrasi itu diterapkan dan owner menyetujui ambang override.
- **Database production adalah Postgres Supabase**, bukan Postgres di Docker:
  repo ini tidak punya `docker-compose`, dan `Dockerfile.coolify` hanya
  menarik image aplikasi. Memindahkan database saja ke VPS tidak viable
  (FK `profiles -> auth.users`, trigger `handle_new_user`, 13 situs
  PostgREST, otorisasi Storage membaca `profiles` di database yang sama).
  Jalur resmi: selesaikan migrasi tertunda bagian 35-40 (verifikasi ledger
  production dulu; snapshot repo berhenti di 34), Drizzle-ifikasi sisa
  PostgREST, baru full move termasuk Auth + Storage. Role aplikasi
  non-owner `atcell_app` disiapkan di `20261211130000` (password hanya di
  platform, tidak di repo). Rincian:
  `docs/operasional/MIGRASI-POSTGRES-VPS.md`. Cutover database adalah
  keputusan owner terpisah, bukan bagian perbaikan bug.

## UI/tema (wajib)

- Satu aksen: biru AtCell (`--color-accent`, light `#0B4ED8`). Hijau
  (`--color-wa`) **hanya** untuk aksi WhatsApp. Jangan tambah warna baru tanpa
  diminta.
- Token warna di `globals.css` menunjuk variabel runtime; mode gelap aktif
  lewat class `.dark` di `<html>` (bukan `prefers-color-scheme` saja). Jangan
  pakai `dark:` untuk membalik satu section saja.
- Radius: tombol/input 8px (`rounded-lg`), kartu 12px (`rounded-xl`), chip
  filter full-pill. Footer terang, bukan navy.
- Font: Plus Jakarta Sans (teks) + JetBrains Mono (IMEI/kode/harga nota) dari
  `src/app/fonts/` via `next/font/local`. Jangan kembali ke
  `next/font/google` atau menambah font tanpa diminta.
- Copy Bahasa Indonesia kasual, kalimat aktif. **Tanpa em-dash (`—`)** di teks
  visible mana pun. Tanpa label bernomor gaya `01/02/03` dan tanpa eyebrow
  (label kapital kecil) di setiap section.
- Foto produk jangan ditimpa badge; keterangan selalu di bawah foto.
- Logo brand HP adalah berkas lokal di `public/brand/icons/` (`BrandLogo`);
  ikon sosmed di footer memakai mask Simple Icons CDN; ikon lain dari
  `lucide-react`. Satu keluarga ikon per tempat, jangan campur.
- Form: `<label>` terlihat di atas input (atau `sr-only` untuk kolom search),
  jangan jadikan placeholder sebagai label.
- `useSearchParams()` wajib di dalam `<Suspense>` (lihat `catalog/page.tsx`).
  Fallback Suspense harus menempati tinggi kontennya (footer mulai di luar
  viewport) atau halaman membaca param di server seperti trade-in: shell
  tanpa cadangan mendorong footer sejauh tinggi konten dan tercatat sebagai
  CLS besar di jaringan lambat. Akar kedua masalah U1/U2 yang sudah selesai
  ada di riwayat `docs/STATUS.md`.
- Jangan pakai `<script>` mentah di layout; pakai `next/script`.
- `src/components/ui/` milik pola shadcn. Jangan edit manual; bungkus dengan
  komponen fitur di `src/components/<fitur>/`.
- Hormati `prefers-reduced-motion` untuk animasi apa pun.

## Deployment dan gotcha

- Build production terjadi di GitHub Actions dan di-push ke GHCR. Coolify
  memakai `Dockerfile.coolify`, yang **hanya** menarik
  `ghcr.io/neiaki/kp:sha-<commit>`; jangan memakai `latest`. Pin harus menunjuk
  commit yang benar-benar ada; satu commit lag memang disengaja.
- Preview Vercel memakai environment yang sama dengan production. Gerbang tulis
  `src/lib/deployment.ts` menolak mutasi dari preview; jangan di-bypass.
  Di production tanpa penanda platform (`VERCEL_ENV`/`COOLIFY_BRANCH`)
  identitas deployment fail-closed: `unknown` tidak boleh menulis kecuali
  `ATCELL_ALLOW_WRITE=YES` disetel sadar oleh operator.
- Secret hanya di platform (Coolify/Vercel), tidak di repo. `.env*` wajib
  ignored; jangan hardcode credential atau URL environment-specific. Daftar
  env kanonis ada di `.env.example`; env baru wajib masuk ke sana dan ke
  blok env runbook deployment (test runbook menggagalkan env yang dibaca
  kode tapi tidak terdokumentasi).
- `/api/health/ready` memeriksa Supabase, `DATABASE_URL`, schema, dan service
  role. Jangan menambahkan detail env atau pesan driver ke respons health.
  `checks.turnstileConfigured` hanya boolean informasi (bukan gerbang 503);
  secret Turnstile tetap wajib dipasang operator di production supaya
  verifikasi manusia pada login/signup aktif.
- Service worker menyimpan `/_next/static` dengan cache-first. Registrar
  sengaja tidak mendaftarkannya di development dan mencabut registrasi lama;
  kalau melihat hydration mismatch setelah edit komponen, unregister service
  worker / clear site data sekali, lalu reload.
- `next dev` menulis ulang blok aturan Next.js di atas. Jangan menghapusnya
  dari diff; commit bersama perubahan lain agar tree bersih.

## Batasan kerja

- Jangan install package baru, ubah route/slug, atau ubah label nav utama
  tanpa konfirmasi.
- Jangan hapus atau rename file/folder yang sudah ada tanpa konfirmasi.
- Repo pribadi ini: perubahan kecil (docs, chore, fix satu commit) langsung
  di-commit dan di-push ke `main`, tanpa PR dan tanpa menunggu konfirmasi.
- Pakai branch `feat/nama` atau `fix/nama` untuk fitur baru atau perbaikan
  fitur yang butuh iterasi; merge ke `main` setelah gate lulus, lalu hapus
  branch.
- PR tidak wajib; buat hanya jika diminta atau untuk repo kolaboratif.
- Jangan jalankan perintah destruktif database atau restore backup tanpa
  konfirmasi (`DROP`, `TRUNCATE`, `DELETE` tanpa `WHERE`, `migrate reset`,
  `pg_restore --clean`).
- Jangan dua agen mengedit tree yang sama bersamaan untuk tugas yang tumpang
  tindih; tugas paralel memakai worktree atau branch terpisah (lihat
  `docs/agents/cara-kerja-agen.md`). Kegagalan gate dari file yang sedang
  diubah sesi lain bukan regresi perubahanmu: periksa `git status` dan
  pemilik file sebelum menyimpulkan sebabnya.
- Halaman portal adalah alat internal: fungsionalitas dulu, jangan redesign
  visualnya tanpa permintaan eksplisit.
- Periksa `git status` dan ahead/behind terhadap origin sebelum commit/push.
  Bila tree berisi WIP sesi lain atau `main` divergen, commit per berkas
  secara eksplisit dan jangan push/merge paksa tanpa keputusan owner.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Project map

When orienting to an unfamiliar module or tracing data flow, read
`docs/agents/project-map.md`. It maps the main interfaces and implementations,
points to sources of truth, and records refactor seams without repeating the
rules above.

For multi-session backlog and current work status, read
`docs/STATUS.md` before starting an item.

### Triage labels

Default five-role vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.
