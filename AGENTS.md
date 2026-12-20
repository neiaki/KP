<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Repository Guidelines

> `CLAUDE.md` mengimpor berkas ini (`@AGENTS.md`); bila dokumen ini konflik dengan kode dan test, kode dan test yang menang, lalu perbarui dokumen.

## Project Overview

Web toko HP At Cell (Paku Jaya, Serpong Utara): etalase publik bilingual ID/EN plus portal operasional staf. Nama package `atcell-web`, private, ESM.

Stack terpin di `package.json`: Next.js `16.5.3` persis (App Router), React `19.3.1`, TypeScript strict (`moduleResolution: bundler`, alias `@/*` ke `./src/*`), Tailwind CSS v4 via `@tailwindcss/postcss`, Drizzle ORM, Supabase (Auth/Postgres/Storage, `@supabase/ssr`), driver `postgres` ke `DATABASE_URL`, Zod, lucide-react. Versi Next ini breaking terhadap training data: baca panduan relevan di `node_modules/next/dist/docs/` sebelum menulis kode Next.

Dua mode berjalan berdampingan, ditentukan satu predikat `isSupabaseConfigured` (URL + publishable/anon key) di `src/lib/supabase/config.ts`, diekspos sebagai `liveBackendEnabled` dari `src/lib/store.ts`:

- **Live**: `NODE_ENV=production` atau Supabase publik terkonfigurasi. Data lewat Server Action, Drizzle, Supabase, RLS, dan Auth.
- **Demo lokal**: tanpa env Supabase memakai `src/lib/mock-data.ts` dan `localStorage`. Jangan menganggap Supabase tersambung hanya karena dependency tersedia; cek env dan `/api/health/ready`.

Titik masuk orientasi: `docs/agents/project-map.md` (peta modul dan sumber kebenaran per area), `docs/STATUS.md` (backlog multi-sesi, baca sebelum memulai item), `docs/produk/PRD-AtCell.md` (visi dan cakupan), `docs/operasional/DEPLOYMENT-REDUNDANCY.md` (runbook deployment kanonis).

## Architecture & Data Flow

- **Dua root layout, tanpa `src/app/layout.tsx`**: `src/app/(public)/[locale]/layout.tsx` (`<html lang>` dinamis `id|en`, locale tidak valid ke `notFound()`) dan `src/app/(portal)/layout.tsx` (selalu `id`). Keduanya memakai `RootProviders`, `htmlClassDenganTema`, `temaGelapDariCookie`, `bodyClass` dari `src/components/root-shell.tsx`: font lokal `src/app/fonts/` via `next/font/local`, tema dari cookie `.dark`, `StoreProvider`, `ServiceWorkerRegistrar`.
- **Publik non-interaktif = Server Component + snapshot**: halaman memanggil `getServerPublicSnapshot()` (`src/lib/public-settings-server.ts`) lalu `getPublicSnapshot()` (`src/lib/actions/public.ts`, Drizzle), meneruskan `{storeSettings, products, inventoryUnits}` sebagai prop ke `*-content.tsx`. Fallback jujur: live ke bentuk kosong, demo ke `src/lib/mock-data.ts`. Layout publik mengambil snapshot yang sama, diubah `toPublicSeed()` (`src/lib/public-seed.ts`), diteruskan sebagai `publicSeed` ke `StoreProvider` (`src/context/store-context.tsx`) supaya store client terhidrasi tanpa fetch kedua. Jangan mengembalikan halaman teks itu ke `useStore` hanya untuk membaca pengaturan; konsekuensinya di demo halaman server menampilkan data contoh awal, bukan editan `localStorage` portal demo.
- **Interaksi tetap client island kecil**: katalog, tracking, trade-in, `WaCta`, form pelanggan membaca `useStore()`. `useSearchParams()` wajib di dalam `<Suspense>` dengan fallback setinggi kontennya (atau baca param di server seperti trade-in), kalau tidak footer terdorong dan CLS besar di jaringan lambat.
- **Portal = client store + Server Action**: halaman `src/app/(portal)/portal/*/page.tsx` memakai `useStore()` ke `useAtCellStore()` (`src/lib/store.ts`). Live memuat `getPortalSnapshot()` (`src/lib/actions/portal.ts`) via PostgREST `createClient()` (`src/lib/supabase/server.ts`, terikat RLS, dibatasi 500/1000 baris) ditambah Drizzle `getDb()` untuk join tertentu. Mutasi hanya lewat Server Action per domain di `src/lib/actions/`; file helper `_*.ts` di folder itu tanpa `"use server"` dan tidak boleh terekspos sebagai action.
- **Drizzle melewati RLS**: `getDb()` (`src/db/client.ts`) koneksi `postgres` langsung ke `DATABASE_URL`, jadi RLS hanya lapisan pertahanan dan guard di action adalah pertahanan utama. `createAdminClient()` (`service_role`, bypass RLS, `src/lib/supabase/admin.ts`) hanya diimpor sempit dari modul server, terutama `src/lib/actions/auth.ts` (invite staf, buat akun pelanggan, nonaktifkan staf).
- **Storage**: `src/lib/actions/storage.ts` via `createClient()`. Bucket `product-images` publik; `service-photos` dan `trade-in-photos` privat dengan signed URL 600 detik. Yang disimpan ke DB adalah `path`, bukan URL.
- **Middleware**: `src/proxy.ts` membuat nonce CSP, refresh sesi Supabase, redirect `/` ke `/id`, guard `/portal`, rewrite subdomain `login.`/`portal.`. Matriks role x path portal di `src/lib/access.ts` (`canAccessPortalPath`, `defaultPortalPath`).
- **API**: `src/app/api/health/live`, `src/app/api/health/ready` (cek Supabase terkonfigurasi, `DATABASE_URL`/probe schema, service role; `checks.turnstileConfigured` hanya boolean informasional, bukan gerbang 503; jangan tambah detail env atau pesan driver ke respons), dan `src/app/api/reviews`.

## Key Directories

| Path | Isi dan catatan non-obvious |
|---|---|
| `src/app/(public)/[locale]/` | Rute publik; pola `page.tsx` server + `*-content.tsx` client bila interaktif |
| `src/app/(portal)/portal/` | Portal staf; layout sidebar di `layout.tsx` folder yang sama |
| `src/lib/actions/` | Server Action per domain (`auth`, `pos`, `inventory`, `products`, `service`, `settings`, `public`, `portal`, `storage`) plus helper `_helpers.ts`, `_mappers.ts`, `_portal-snapshot.ts`, dll. |
| `src/lib/supabase/` | `config.ts` (predikat env), `server.ts` (`createClient`), `admin.ts` (`createAdminClient`), `cookie-options.ts` |
| `src/lib/store.ts`, `store-demo.ts`, `mock-data.ts` | Hook `useAtCellStore` + `liveBackendEnabled`; mesin demo `localStorage` hanya `import()` dinamis agar chunk contoh tidak masuk bundle production |
| `src/db/` | `client.ts` (`getDb`, `dbBatch`, pool/timeout) dan `schema.ts` (cermin Drizzle kanonis, tipe via `$inferSelect`/`$inferInsert`) |
| `src/components/` | `public/`, `portal/`, `chat/`, `pwa/`; `ui/` pola shadcn, jangan edit manual, bungkus sebagai komponen fitur |
| `src/types/index.ts`, `database.ts` | Tipe domain frontend (`UserRole`, `Product`, `InventoryUnit`, `Transaction`, `ServiceTicket`, dst.) |
| `supabase/migrations/` | Migrasi SQL kanonis production, diterapkan berurutan menurut nama file |
| `supabase/RUN-ALL-PENDING.sql` | Gabungan seluruh migrasi untuk project kosong, urut mengikuti ketergantungan antar-migrasi; wajib regenerasi tiap migrasi baru |
| `scripts/` | Backup/restore/watchdog/smoke/perf; lihat Development Commands |
| `services/` | Pilot polyglot shadow `ops-go` (Go), `shop-rs` (Rust), `ai-py` (Python), belum terhubung ke production |
| `docs/STATUS.md`, `docs/agents/`, `docs/operasional/`, `docs/produk/` | Backlog terbuka satu-satunya, peta modul dan aturan kerja agen, runbook aktif, PRD dan SRS; `docs/README.md` indeksnya |

## Development Commands

```bash
bun install --frozen-lockfile   # install persis bun.lock; dipakai CI, Docker, Vercel
bun run dev                     # next dev (Turbopack), http://localhost:3000/id
bun run build                   # next build --webpack; wajib lolos, jangan Turbopack untuk prod
bun run start                   # next start atas hasil build lokal
bunx tsc --noEmit               # typecheck; tidak ada script typecheck, wajib bersih
bun run lint                    # ESLint; wajib bersih, jangan tambah warning/error baru
bun run test                    # node --experimental-strip-types --test tests/*.test.ts
node --experimental-strip-types --test tests/<nama>.test.ts   # satu berkas test
bun audit                       # gate security.yml, lihat Testing & QA
bun run smoke:render            # 8 halaman publik vs build lokal + asersi negatif markup
bun run smoke:deployment -- <url>
bun run perf                    # Lighthouse median 3 run/halaman, build lokal port 3210
make -C services/ops-go check   # gofmt-check + vet + go test + build
make -C services/shop-rs check  # fmt-check + clippy -D warnings + cargo test
make -C services/ai-py test     # pytest, pakai .venv bila ada
```

Backup dan restore lewat alias `bun run backup:postgres|backup:offsite|backup:storage`, `restore:drill`, `restore:storage-drill`, dan `watchdog`; `atcell-db-reaper.sh`, `purge-ip-dari-riwayat.sh`, `seed-demo-customers.mjs` dijalankan langsung dengan `bash`/`node`. Restore bersifat destruktif (`pg_restore --clean` dengan guard): wajib konfirmasi sebelum menjalankan.

Urutan gate CI `.github/workflows/ci.yml`: `test` lalu `tsc` lalu `lint` lalu `build`.

## Code Conventions & Common Patterns

- **Urutan guard mutasi wajib**: `requireWriteAccess()` (sinkron; `src/lib/deployment.ts` menolak preview dan identitas `unknown` fail-closed kecuali operator menyetel `ATCELL_ALLOW_WRITE=YES`) lalu `requireRole([...])` (async, profil dari sesi) lalu validasi Zod `safeParse` dari `src/lib/validations.ts` lalu query. Jangan pernah menerima peran, harga, atau status otorisasi dari client. Koneksi Drizzle melewati RLS, jadi urutan ini pertahanan utamanya.
- **Hasil action seragam**: `ActionResult<T> = {ok:true,data} | {ok:false,error}` dengan `ok()`/`fail()`/`backendOffline()` di `_helpers.ts`; pesan validasi lewat `pesanValidasiDariIssues()`.
- **Rumus mode live disalin persis di tiga tempat** (`src/lib/store.ts`, `src/components/root-shell.tsx`, `src/lib/public-settings-server.ts`): ubah ketiganya bersamaan atau jangan sama sekali. `VERCEL_ENV` tidak terlihat dari bundle client, rumus yang berkonsultasi ke identitas deployment akan menyimpang antara server dan hidrasi browser. Di komponen, mode live hanya dari `liveBackendEnabled`; jangan baca env Supabase terpisah.
- **POS sebagai acuan transaksi**: `executeSale(raw)` (`src/lib/actions/pos.ts`) satu `db.transaction`, harga diambil dari baris `inventory_units`, kunci `.for("update")`, tolak status selain `available` dan unit demo, panggil `setAuditActor(tx, profile.id)` untuk trigger audit (`set_config('atcell.actor_id', ...)`). Harga trade-in `offeredPrice` adalah input penilaian sales yang disengaja, dibatasi server sampai harga unit; jangan diam-diam menggantinya dengan hitungan server sebelum Fase 2 trade-in dinamis diterapkan dan owner menyetujui ambang override.
- **`dbBatch`** (`src/db/client.ts`): langkah berurutan bila pool efektif 1 koneksi, paralel bila lebih dari 1; deadline per langkah default 10 detik, `statement_timeout` PostgreSQL bawaan 8 detik dijepit 1000 sampai 30000 ms; tidak boleh nested. Dipakai untuk baca publik berbagi pool kecil. Transaksi multi-langkah yang atomik memakai `db.transaction`, bukan `dbBatch`. Baca `src/db/client.ts` sebelum mengubah timeout, pool, atau urutan batch.
- **Cache snapshot publik 60 detik** (`src/lib/public-snapshot-cache.ts`): in-memory per proses, stale-if-error 5 menit, counter generasi menolak tulisan dari promise yang dimulai sebelum invalidasi, hanya hasil sukses yang di-cache (hasil kosong dari kegagalan DB tidak di-cache); `getPublicSnapshot()` juga mendedupe promise in-flight. Setiap mutasi produk, inventaris, POS, dan pengaturan wajib memanggil `invalidatePublicSnapshotCache()` (sudah ada di `products.ts`, `inventory.ts`, `pos.ts`, `settings.ts`). Asumsi satu container sama dengan rate limiter in-memory `src/lib/rate-limit.ts`: bila replika ditambah, cache dan limiter harus pindah ke store bersama; jangan menaikkan `MAX_BUCKETS` tanpa memahami eviction.
- **Sanitasi publik**: `getPublicSnapshot()`/`getPublicInventory()` hanya unit `available`, IMEI disensor menjadi `****` ditambah ekor, `purchase_cost` dipaksa 0 lewat `mapUnit(row, includePurchaseCost=false)` di `_mappers.ts`. Jangan pernah bocorkan IMEI utuh 15 digit atau harga modal ke client publik.
- **IMEI dan tiket**: IMEI tepat `/^\d{15}$/` (`imeiSchema` di `validations.ts`) plus cek duplikat ke `inventoryUnits`, berlaku di registrasi inventaris, POS, dan trade-in. Kode tiket `SRV-YYYYMMDD-XXXXXXXX` (base32 tanpa `I`, `L`, `O`, `U`) dibuat trigger SQL `generate_ticket_code()` untuk live atau `generateTicketSuffix()` jalur demo (`src/lib/store-demo.ts`); trigger selalu menimpa kode dari pemanggil kecuali inserter owner `postgres`, jangan kembalikan early-return yang menghormati kode client. Alur status: `received` ke `diagnosing` ke `waiting_approval` ke `in_progress` ke `testing` ke `completed` ke `picked_up`, plus `cancelled`. Konstanta contoh ada di modul daun `src/lib/ticket-code.ts`; komponen client dilarang mengimpor `TICKET_CODE_EXAMPLE` dari `validations.ts` karena menarik Zod ke semua rute.
- **Uang dan gambar produk**: format selalu `formatIDR()` dari `src/lib/utils.ts`; harga jual dari `selling_price` DB (helper turunan di `pricing.ts`/`unit-pricing.ts`/`trade-in-pricing.ts`), jangan hardcode harga di komponen. Produk memakai `official_images` (baru) dan `second_images` (second); `image_url` hanya fallback.
- **SQL dan fetch keluar**: SQL mentah hanya parameter terikat; identifier hanya dari konstanta hardcoded (`sql.identifier` plus daftar `BAHAN_FOTO` di `storage.ts`), tidak pernah dari input. Pencarian teks publik memakai `strpos(lower(...)) > 0`, bukan `ILIKE` pola input, supaya `%`/`_` pemanggil tidak jadi wildcard. Fetch server keluar (Google Places, Turnstile siteverify) wajib `AbortSignal.timeout` dan URL konstan; secret tidak pernah masuk log atau respons. Satu-satunya `dangerouslySetInnerHTML` adalah JSON-LD dan wajib lewat `escapeJsonLd`.
- **Auth dan storage**: login memakai username, bukan email; pelanggan dengan nomor valid juga dicocokkan nomornya. Signup mandiri hanya membuat peran `customer` (dipaksa trigger `handle_new_user`); staf dibuat lewat invite Admin. `signPhotoPaths` hanya menandatangani path yang terpakai di data atau folder staf pemanggil; bucket baru wajib policy dan migration; aturan folder ditegakkan policy `storage.objects` sejak `20261211120000`, jangan melonggarkan policy untuk memperbaiki jalur aplikasi, perbaiki action-nya.
- **Migrasi kanonis**: `supabase/migrations/*.sql` satu-satunya sumber skema production, diterapkan berurutan menurut nama file lewat SQL Editor/`psql` lalu dicatat manual ke ledger (`supabase db push` bukan jalur resmi). Jangan edit migrasi yang sudah diterapkan; buat file timestamp baru. Migrasi baru wajib, dalam satu perubahan: (1) baris baru di tabel migrasi runbook `docs/operasional/DEPLOYMENT-REDUNDANCY.md`, (2) regenerasi `supabase/RUN-ALL-PENDING.sql` plus entri `SECTIONS` di `tests/run-all-pending.test.ts`, (3) snapshot ledger hanya setelah benar-benar terap di production. `drizzle-kit generate` dan `supabase/drizzle-generated/` hanya artefak referensi, jangan dijalankan ke production.
- **Database production adalah Postgres Supabase**, bukan Postgres di Docker (tidak ada `docker-compose`; `Dockerfile.coolify` hanya menarik image aplikasi). Memindahkan database saja ke VPS tidak viable (FK `profiles` ke `auth.users`, trigger `handle_new_user`, banyak situs PostgREST, otorisasi Storage membaca `profiles` di DB yang sama); cutover database adalah keputusan owner terpisah, rincian di `docs/operasional/MIGRASI-POSTGRES-VPS.md`.
- **Polyglot shadow**: inti tetap TypeScript/Next (UI, routing, Server Actions, auth, POS berkunci, IMEI, RLS, transaksi uang/stok). `services/ops-go` cermin watchdog/reaper/smoke dengan skrip shell tetap kanonis sampai paritas terbukti; `services/shop-rs` cermin algoritma tag/filter `src/lib/shop.ts`, belum diikat ke production karena pekerjaan CPU saat ini orde milidetik, kandidat berikutnya PDF via Typst/Meilisearch; `services/ai-py` draf deskripsi produk fallback template, tanpa akses DB, keputusan memakai hasil tetap di Next dan manusia. Kontrak antar-service HTTP/API, bukan DB bersama; service tepi tidak menulis tabel inti dan tidak memegang `service_role`; wajib ada jalur fallback bila service mati; promosi adalah keputusan terpisah per `docs/agents/polyglot-architecture.md`. Jangan memanggil service itu dari Next tanpa jalur promosi di dokumen tersebut.
- **UI/tema wajib (ringkas)**: satu aksen biru AtCell (`--color-accent`, light `#0B4ED8`), hijau `--color-wa` hanya aksi WhatsApp, jangan tambah warna tanpa diminta. Mode gelap lewat class `.dark` di `<html>`; token warna di `globals.css` menunjuk variabel runtime; jangan pakai `dark:` untuk membalik satu section saja. Radius tombol/input `rounded-lg` (8px), kartu `rounded-xl` (12px), chip filter full-pill; footer terang. Font Plus Jakarta Sans + JetBrains Mono dari `src/app/fonts/` via `next/font/local`, jangan kembali ke `next/font/google`. Copy Bahasa Indonesia kasual kalimat aktif, tanpa em-dash di teks visible, tanpa label bernomor `01/02/03` dan tanpa eyebrow kapital kecil; foto produk tidak ditimpa badge. `<label>` terlihat di atas input (atau `sr-only` untuk search), placeholder bukan label. Satu keluarga ikon per tempat (brand lokal `public/brand/icons/`, sosmed mask Simple Icons, lain lucide-react). Jangan pakai `<script>` mentah; pakai `next/script`. Hormati `prefers-reduced-motion`.
- **Batasan kerja**: jangan install package baru, ubah route/slug atau label nav utama, atau hapus/rename file yang sudah ada tanpa konfirmasi. Perubahan kecil (docs, chore, fix satu commit) pada prinsipnya lewat PR karena branch protection `main` mewajibkan PR dengan `required_approving_review_count=0` (persetujuan minimum nol), check wajib `verify`, `security`, dan `database-tests` berstatus strict, serta `enforce_admins=false`; maintainer solo karena itu masih bisa push langsung ke `main` sebagai bypass admin bila mendesak (remote mencatat bypass tersebut), tetapi alur normal tetap PR; fitur atau fix yang butuh iterasi memakai branch `feat/<nama>` atau `fix/<nama>`, merge setelah gate lulus lalu hapus branch. Sebelum commit/push periksa `git status` dan ahead/behind terhadap origin; bila tree berisi WIP sesi lain, commit per berkas secara eksplisit. Jangan dua agen mengedit tree yang sama bersamaan untuk tugas tumpang tindih; tugas paralel memakai worktree atau branch terpisah. Halaman portal alat internal: fungsionalitas dulu, jangan redesign visual tanpa permintaan eksplisit.

## Important Files

- `src/proxy.ts`: nonce CSP, refresh sesi, guard portal, rewrite subdomain, redirect `/`.
- `src/components/root-shell.tsx`: `RootProviders` bersama kedua root layout (font, tema, store, service worker).
- `src/lib/supabase/config.ts`: satu-satunya predikat `isSupabaseConfigured()`/`isSupabaseAdminConfigured()`.
- `src/lib/store.ts`: `useAtCellStore(publicSeed?)`, `liveBackendEnabled`, pemuatan live vs demo.
- `src/lib/public-settings-server.ts`: `getServerPublicSnapshot()` untuk semua halaman publik server.
- `src/lib/actions/public.ts`: `getPublicSnapshot()`, `getPublicInventory()`, `getPublicImageUrls()` (rate limit + cache 60 detik + dedupe in-flight).
- `src/lib/public-snapshot-cache.ts`: TTL, stale-if-error, generasi, invalidasi cache snapshot.
- `src/lib/actions/_helpers.ts`: `requireWriteAccess`, `requireRole`, `getCurrentProfile`, `setAuditActor`, `ActionResult`.
- `src/lib/actions/pos.ts`: `executeSale()` transaksi POS + trade-in, pola acuan guard ke Zod ke transaksi Drizzle.
- `src/lib/actions/portal.ts`: `getPortalSnapshot()` portal (PostgREST RLS + Drizzle campuran).
- `src/lib/actions/storage.ts`: `uploadPhoto()`/`signPhotoPaths()`, whitelist bucket dan `BAHAN_FOTO`.
- `src/db/client.ts`: `getDb()`, `dbBatch()`/`dbBatchStep()`, `withConnectionGuard()`, pool dan `statement_timeout`.
- `src/db/schema.ts`: tabel Drizzle kanonis.
- `src/lib/validations.ts`: semua schema Zod action; `src/lib/ticket-code.ts` modul daun untuk konstanta contoh tiket.
- `src/lib/deployment.ts`: `getDeploymentKind()`/`checkWriteAccess()` gerbang tulis preview/unknown.
- `src/lib/access.ts`: matriks role x path portal.
- `src/app/api/health/ready/route.ts`: probe kesiapan tanpa membocorkan detail env.
- `supabase/migrations/`, `supabase/RUN-ALL-PENDING.sql`, `supabase/migrations-ledger.snapshot`: migrasi kanonis, gabungan untuk project kosong, ledger production.
- `docs/operasional/DEPLOYMENT-REDUNDANCY.md`: runbook deployment kanonis (env, tabel migrasi, health, backup/restore/rollback).
- `docs/agents/project-map.md`, `docs/agents/polyglot-architecture.md`, `docs/agents/loop-engineering.md`: peta modul, keputusan polyglot, loop audit dan burn-down backlog.
- `docs/STATUS.md`: satu-satunya sumber backlog terbuka lintas sesi.
- `.env.example`: daftar env kanonis; `Dockerfile.coolify`: hanya menarik image GHCR `sha-<commit>`.

## Runtime/Tooling Preferences

- **Node 24 adalah runtime aplikasi, server, dan test runner** (`engines.node >= 24`, CI Node 24). **Bun 1.5.0 hanya package manager dan task runner** (`bun.lock`, `bun install --frozen-lockfile`, `bun run`, `bunx`); skrip `test` memanggil binari `node` langsung. Di Docker binari Bun hanya disalin untuk install, `CMD` tetap `next start` lewat shebang Node.
- **Build production selalu webpack**: `bun run build` = `next build --webpack`; Dockerfile builder menjalankan `bun run build -- --webpack` dengan `NODE_OPTIONS=--max-old-space-size=3072`. Jangan ganti ke Turbopack tanpa alasan dan pengukuran.
- **Build image tidak pernah di VPS**: `docker-publish.yml` (push `main` + `workflow_dispatch`) menjalankan gate yang sama lalu push ke GHCR sebagai `sha-<commit>` selalu dan `latest` hanya dari `main`. `Dockerfile.coolify` hanya `FROM ghcr.io/neiaki/kp:sha-<40 digit>`: dilarang `latest` (Coolify `--no-cache` tidak menarik ulang tag yang sudah ter-cache; deploy hijau tapi image lama). Satu commit lag disengaja dan bentuk tag dijaga `tests/deploy-image-pin.test.ts`. `Dockerfile` multi-stage terpin digest, runner non-root port 3000 dengan `curl` untuk healthcheck Coolify, tanpa direktif `HEALTHCHECK` sendiri, tanpa `output: standalone`.
- **Env dan secret**: `.env.example` kanonis (salin ke `.env.local`); `.gitignore` mengabaikan `.env*` kecuali contohnya, plus `.env.production(.local)` eksplisit. Env baru wajib masuk `.env.example` dan blok env runbook deployment; test `deployment-runbook` menggagalkan env yang dibaca kode tapi tidak terdokumentasi. Secret hanya di platform (Coolify/Vercel/GitHub secrets), tidak pernah di repo dan tidak di-hardcode. Bedakan sumber nilai: `NEXT_PUBLIC_*` dibekukan saat build ke bundle (`NEXT_PUBLIC_SUPABASE_URL`, publishable/anon key, `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_COMMIT_SHA`); server-only dibaca runtime (`DATABASE_URL`, secret Supabase, `TURNSTILE_SECRET_KEY`, `SENTRY_DSN`/`SENTRY_AUTH_TOKEN`, `SITE_URL`, `ANDROID_APP_SHA256` sengaja tanpa prefix `NEXT_PUBLIC_`). Kosong bukan error: tanpa Supabase ke mode demo, tanpa `TURNSTILE_SECRET_KEY` verifikasi manusia dilewati, tanpa DSN Sentry `Sentry.init()` tidak jalan. Preview Vercel memakai env production yang sama dan gerbang tulis menolak mutasinya.
- **Lint/format**: ESLint flat config (`eslint-config-next/core-web-vitals` + typescript), ignore `.next/**`, `out/**`, `build/**`, `next-env.d.ts`, `Z-file/**`. Tidak ada formatter script; jangan menambah warning/error lint.
- **Service worker**: registrar tidak mendaftarkannya di development dan mencabut registrasi lama; cache-first untuk `/_next/static`. Bila hydration mismatch setelah edit komponen, unregister service worker / clear site data sekali lalu reload.
- **Polyglot gate**: masing-masing service punya `Makefile` sendiri (`check` untuk Go dan Rust, `test` untuk Python) dan CI path-filtered yang sengaja bukan required check. `bunx drizzle-kit generate` hanya artefak referensi offline.

## Testing & QA

- **Framework**: tanpa Jest/Vitest/Playwright/jsdom. Suite memakai `node:test` + `node:assert/strict`, berkas TS dijalankan lewat type-stripping Node (`--experimental-strip-types`, impor memakai ekstensi `.ts`, mis. `../src/lib/access.ts`). Ada sekitar 129 berkas datar `tests/*.test.ts`, semua mengimpor `node:test` dan `node:assert/strict`. Jalankan satu berkas dengan `node --experimental-strip-types --test tests/<nama>.test.ts`.
- **Wiring / source-text dominan**: mayoritas test membaca teks sumber lalu mengasersi regex atas impor, nama variabel, baris pertama `"use client"`/`"use server"`, urutan panggilan (`requireRole(`, `db.transaction(` sebelum `.for("update")`), dan sinkronisasi dokumen dengan kode (env runbook vs kode, `RUN-ALL-PENDING.sql` vs daftar migrasi). Mengubah nama/impor/variabel atau memindahkan kode bisa mematahkan test yang perilakunya benar: jalankan berkas test terkait itu saja sebelum menyimpulkan regresi, dan perbarui test hanya bila kontraknya memang berubah dengan sengaja, jangan perbarui diam-diam untuk membuat hijau.
- **Unit/perilaku langsung**: sebagian test mengimpor modul `src/lib/*.ts` apa adanya untuk fungsi murni; termasuk server TCP tiruan protokol Postgres (`db-client-transaction-guard`, `db-client-statement-timeout`) dan test proses anak yang crash.
- **DB opt-in**: suite yang butuh database pola bakunya melewati `test(..., {skip})` bila `DATABASE_URL` tidak ada atau tidak bisa dihubungi (cek koneksi dulu, bukan env saja), jadi `skip`, bukan gagal. Berkasnya antara lain `rls-db`, `audit-trail-db`, `audit-actor-actor`, `migration-ledger`, dan lapis 2 `pos-concurrent-sale`. Konsekuensi: `bun run test` lokal tanpa `DATABASE_URL` tidak setara dengan workflow database.
- **Formal access matrix**: `tests/access-formal-matrix.test.ts` memeriksa penuh 13 path x 4 role atas `canAccessPortalPath`/`defaultPortalPath` di `src/lib/access.ts`, termasuk subpath dan path tak dikenal yang fallback admin-only. Tabelnya restatement kebijakan: perubahan kebijakan mengubah `access.ts` dan tabel test bersama-sama. Sebelum merge perubahan pada `src/lib/access.ts`, `src/proxy.ts`, rute portal, atau domain `UserRole`, jalankan test formal ini secara eksplisit.
- **Gate CI**: `.github/workflows/ci.yml` job `verify` (push `main` + semua PR, timeout 15 menit) urutannya persis `bun install --frozen-lockfile`, `bun run test`, `bunx tsc --noEmit`, `bun run lint`, `bun run build`. Workflow `.github/workflows/database-tests.yml` adalah required check terpisah tanpa path filter: Postgres 17 polos (bukan replika Supabase), menerapkan seluruh migrasi, ledger diisi dari `supabase/migrations-ledger.snapshot`, database selalu baru dan tidak menyentuh production. `.github/workflows/security.yml`: `bun audit --audit-level=high --ignore=GHSA-vfj7-8cjw-p6xm` (advisory `braces` rantai dev terdaftar; high baru tetap menggagalkan), cek manual floor `next >= 16.3.6`, dan scan OSV `continue-on-error` yang hanya advisory. `bun audit fix` hanya bila diff `bun.lock` kecil dan gate penuh tetap hijau sesudahnya.
- **Manual di luar gate** (terhadap build lokal, `smoke:render` dan `perf` butuh `.next/BUILD_ID`): `bun run smoke:render` merender 8 halaman publik termasuk asersi negatif markup terlihat (tidak ada IMEI utuh 15 digit dan tidak ada `purchase_cost`; isi `<script>` dan atribut placeholder contoh sengaja dibuang dari pemeriksaan itu); `bun run smoke:deployment -- <url>`; `bun run perf` Lighthouse median 3 run/halaman (angka lab di lingkungan tanpa database adalah artefak jalur gagal snapshot, bukan bukti production).

## Aturan mengikat tambahan

Aturan dari versi kanonis lama yang tidak diringkas ulang di atas dan tetap mengikat:

- **Role aplikasi**: role non-owner `atcell_app` disiapkan di migration `20261211130000` (`BYPASSRLS`, hanya DML `public`, tanpa akses schema `auth`); password hanya dipasang operator di platform, tidak pernah di repo.
- **Jalur pindah database**: verifikasi ledger production dulu, selesaikan migrasi tertunda, Drizzle-ifikasi sisa PostgREST, baru full move termasuk Auth dan Storage; bukan memindah Postgres saja. Rincian: `docs/operasional/MIGRASI-POSTGRES-VPS.md`.
- **Storage folder policy**: policy `storage.objects` sejak `20261211120000` mengizinkan tulis/hapus hanya folder profil sendiri, dan baca folder sendiri atau path yang terpasang di `photo_urls`.
- **Turnstile di production**: secret Turnstile wajib dipasang operator di production (`TURNSTILE_SECRET_KEY`) agar verifikasi manusia pada login/signup aktif.
- **Perintah destruktif database**: di luar restore terkonfirmasi, `DROP`, `TRUNCATE`, `DELETE` tanpa `WHERE`, dan `migrate reset` dilarang tanpa konfirmasi.
- **Divergensi dan atribusi gate**: bila `main` divergen, jangan push/merge paksa tanpa keputusan owner; kegagalan gate dari file yang sedang diubah sesi lain bukan regresi perubahanmu, periksa `git status` dan pemilik file sebelum menyimpulkan sebab.
- **PR**: branch protection `main` mewajibkan PR (persetujuan minimum `required_approving_review_count=0`, check wajib `verify`, `security`, `database-tests` strict, `enforce_admins=false`); repo pribadi ini memakai bypass admin hanya bila mendesak, bukan menganggap PR tidak wajib.
- **Blok aturan Next.js**: `next dev` menulis ulang blok `nextjs-agent-rules` di atas; jangan hapus dari diff, commit bersama perubahan lain agar tree bersih.
- **Bahasa baru di polyglot**: bahasa baru hanya untuk pekerjaan nyata baru; menulis ulang pekerjaan yang sama persis dengan bahasa lama adalah biaya permanen tanpa manfaat.
- **Agent skills**: issue tracker di GitHub Issues repo ini (`docs/agents/issue-tracker.md`); label triage default lima peran `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` (`docs/agents/triage-labels.md`).

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
