# Migrasi dari Supabase ke PostgreSQL di VPS (DRAF)

Status: **draf persiapan, bukan izin eksekusi.** Dokumen ini disiapkan
atas permintaan owner yang ingin database dan web berada langsung di
VPS sendiri dan meninggalkan Supabase. Sintesis dari tujuh agen
penilai independen dan keputusan owner atas poin-poin di bagian akhir
harus melengkapi dokumen ini sebelum fase apa pun dijalankan.

## Ringkasan keputusan yang sedang disiapkan

- PostgreSQL 17 berjalan di VPS yang sama dengan aplikasi, sebagai
  resource terpisah di Coolify pada jaringan privat, tanpa port
  publik.
- Aplikasi tidak lagi bergantung pada Supabase untuk database, auth,
  dan storage. Browser tetap tidak bicara langsung ke database:
  disiplin server action sebagai satu-satunya jalur tulis tidak
  berubah.
- Supabase lama tidak dihapus pada hari cutover. Ia menjadi jalur
  rollback sampai masa soak selesai.

## Inventaris pemakaian Supabase saat ini

Bukti dari repo per Desember 2026:

| Fitur Supabase | Pemakaian nyata | Bukti |
|---|---|---|
| PostgreSQL langsung via Drizzle | Jalur server action utama sudah memakai koneksi `postgres` langsung ke `DATABASE_URL`, bukan PostgREST | `src/db/client.ts`, `src/db/schema.ts` |
| PostgREST via klien supabase-js | Sebagian query portal/produk/POS masih memakai `supabase.from(...)` | `src/lib/actions/portal.ts`, `products.ts`, `pos.ts`, `public.ts` |
| Auth (GoTrue) | `signInWithPassword` satu titik login, `signOut`, `getUser`, `getClaims` di sesi/proxy, dan admin `createUser`/`updateUserById`/`deleteUser` untuk staf dan pelanggan | `src/lib/actions/auth.ts`, `src/lib/actions/_helpers.ts`, `src/proxy.ts` |
| Alur login | Username dicari di tabel `profiles`, email pemiliknya dipakai untuk verifikasi password oleh GoTrue, lalu cookie sesi SSR dibuat | `src/lib/actions/auth.ts` (`signInWithUsername`) |
| Storage | Hanya dua operasi: unggah foto privat dan membuat signed URL 600 detik. Bucket: `product-images` publik, `service-photos` dan `trade-in-photos` privat | `src/lib/actions/storage.ts` (`uploadPhoto`, `signPhotoPaths`) |
| RLS dan `auth.uid()` | 15 kemunculan di 3 berkas migration; `private.current_actor_id()` 8 kemunculan. Pertahanan utama tetap guard server action | `supabase/migrations/` |
| Realtime | Tidak dipakai sama sekali | Tidak ada `channel(` atau listener realtime di `src/` |
| Browser client | Tidak ada komponen yang mengimpor klien browser Supabase. Browser hanya bicara ke Server Action | `src/lib/supabase/client.ts` hanya dirujuk konfigurasi cookie |
| Edge Functions | Tidak ada | Folder `supabase/functions` tidak ada |

Kesimpulan inventaris: database adalah bagian termudah karena jalur
Drizzle langsung sudah menjadi jalur utama. Yang paling sulit adalah
auth dan storage, karena keduanya saat ini adalah produk jadi
(Gotrue dan Storage API) yang harus diganti komponen sendiri. Realtime
dan PostgREST publik tidak perlu diganti sama sekali.

## Target arsitektur di VPS

```text
Internet -> Traefik (Coolify) -> container Next.js
                                  |
                                  | jaringan privat Coolify, tanpa port publik
                                  v
                          PostgreSQL 17 (satu container)
                          volume persisten, pg_dump terjadwal
                                  |
                                  +-> volume storage aplikasi
                                      (bucket privat dan publik)
```

Catatan keputusan yang masih terbuka:

- Pooling: satu container aplikasi dengan pool kecil tidak butuh
  Supavisor/PgBouncer pada awalnya. Keputusan ditinjau hanya bila
  jumlah koneksi terbukti menjadi masalah, bukan dipasang di muka.
- Postgres tidak pernah menerima koneksi dari internet. Akses
  operator lewat jaringan Docker VPS atau SSH tunnel.
- Backup memakai jalur yang sudah ada (`scripts/backup*.sh` dengan
  dump custom format dan verifikasi TOC berisi `auth users` perlu
  disesuaikan karena skema `auth` GoTrue tidak lagi ikut) ditambah
  bukti restore terjadwal dan salinan off-site yang sampai sekarang
  masih terbuka di `docs/STATUS.md` item N7.

## Pengganti Auth

Rancangan pengganti, mempertahankan kontrak yang terlihat pemanggil:

1. Kolom `password_hash` ditambahkan ke `profiles` lewat migration
   baru. Hash lama GoTrue berbentuk bcrypt dan dapat diverifikasi
   library bcrypt di Node, sehingga akun lama tetap bisa masuk dan
   di-hash ulang ke algoritma final pada login berikutnya. Format
   hash harus dibuktikan dari dump staging, tidak ditebak.
2. `signInWithUsername` berubah isi, bukan bentuk: cari profil dari
   username atau nomor pelanggan seperti sekarang, verifikasi
   password dari `password_hash`, lalu terbitkan cookie sesi
   httpOnly bertanda tangan (HMAC atau JWT dengan secret dari
   environment) berisi id profil dan waktu kedaluwarsa.
3. `requireRole` dan `getCurrentProfile` membaca cookie sesi itu dan
   tetap mengambil peran terbaru dari tabel `profiles`, bukan dari
   klaim cookie yang bisa basi.
4. Pembuatan staf (invite admin), pembuatan akun pelanggan, ganti
   password, dan hapus akun yang sekarang memakai admin API GoTrue
   menjadi operasi tabel langsung dengan hash baru. Trigger
   `handle_new_user` menjadi tidak diperlukan dan pensiun setelah
   cutover, sesuai urutan perbaikan yang sudah dicatat di item N13.
5. `src/proxy.ts` mengganti `getUser`/`getClaims` Supabase dengan
   verifikasi cookie sesi sendiri. Runtime proxy harus dipilih sadar:
   verifikasi HMAC harus jalan di runtime yang benar-benar dipakai
   proxy, dan tes harus membuktikan cookie subdomain `login.` dan
   `portal.` tetap berperilaku sama.
6. Cookie sesi adalah satu per browser seperti sebelumnya. Masalah
   multi-tab yang sudah diselesaikan lewat penanda sesi di
   `src/lib/session-tab.ts` tidak berubah perilakunya.

## Pengganti Storage

Kontrak `uploadPhoto` dan `signPhotoPaths` di lapisan action tidak
berubah; yang diganti adalah mesin di baliknya:

- Berkas ditulis ke volume lokal VPS dengan kunci objek yang sama
  persis (`buildPhotoObjectKey` dan validasinya dipakai ulang).
- Bucket publik `product-images` dilayani sebagai berkas statis
  privat jaringan lewat route baca khusus atau volume yang dipasang
  baca-saja ke container aplikasi.
- Bucket privat dilayani lewat route dengan token bertanda tangan
  berumur 600 detik, setara signed URL lama. Pemeriksaan wewenangnya
  tetap dua lapis yang sudah ada: path harus terpakai di
  `service_tickets`/`trade_in_records` atau berada di folder staf
  pemanggil. Token hanya menandatangani path yang lolos pemeriksaan
  itu, tidak pernah path pilihan bebas pemanggil.
- Migrasi objek dilakukan dengan mengekspor daftar objek dari
  metadata existing dan menyalin berkas per bucket, lalu memverifikasi
  SHA-256 dan ukuran terhadap manifest sebelum cutover.

## Pengganti RLS dan PostgREST

- Koneksi aplikasi memakai satu peran database pemilik aplikasi.
  Karena pertahanan utama sudah dinyatakan di `AGENTS.md` sebagai
  guard server action, RLS untuk jalur PostgREST tidak dibuat ulang.
  Konsekuensinya eksplisit: tidak ada lagi jalur baca publik langsung
  ke database, dan tidak ada lagi `auth.uid()` di policy.
- Setiap query `supabase.from(...)` yang tersisa diganti query Drizzle
  dengan pola yang sudah dipakai jalur utama, dalam commit terpisah
  per domain dan sebelum cutover, agar cutover database tidak ikut
  mengubah bentuk query.
- `private.current_actor_id()` diganti membaca id aktor dari sesi
  aplikasi melalui `set_config` yang sudah ada di jalur Drizzle.
  Usulan fallback `auth.uid()` pada keputusan D3 menjadi tidak
  relevan dan ditutup sebagai digantikan migrasi ini.
- Aturan integritas DB usulan di `DB-INTEGRITY.md` menjadi lebih
  penting, bukan kurang: tanpa RLS/PostgREST, constraint database
  adalah lapisan kedua setelah guard action.

## Fase migrasi

Fase 0: keputusan. Owner memutuskan daftar di bagian akhir. Tidak ada
perubahan kode sebelum fase ini selesai.

Fase 1: permukaan query. Ganti sisa `supabase.from(...)` dengan
Drizzle sambil Supabase masih hidup. Gate penuh hijau per commit.
Fase ini aman dan bisa dibatalkan kapan pun.

Fase 2: auth dan storage pengganti di balik mode konfigurasi lokal.
Bangun verifikasi password, sesi cookie, dan penyajian berkas lokal
sebagai jalur alternatif yang hanya aktif di staging. Uji dengan dump
staging: login semua peran, invite staf, ganti password, unggah dan
pratinjau foto privat, foto katalog publik.

Fase 3: rehearsal di VPS staging. Restore dump production ke
PostgreSQL VPS staging, jalankan suite test dengan `DATABASE_URL`
staging, runbook `DB-INTEGRITY.md`, dan drill restore. Catat semua
perbedaan hasil, bukan hanya yang hijau.

Fase 4: cutover. Jendela pemeliharaan singkat: hentikan tulis,
ekspor dump final, restore ke production VPS, salin objek storage,
verifikasi hash, ganti environment aplikasi, nyalakan. Supabase lama
dibiarkan utuh dan tidak menerima tulis sejak titik ini.

Fase 5: soak dan pensiun. Masa soak dengan rollback satu perintah
(kembalikan environment ke Supabase lama) selama SQL dump final belum
jauh tertinggal. Pensiun Supabase hanya setelah soak selesai dan
backup restore di VPS terbukti dari drill terjadwal.

## Risiko yang harus diakui sebelum memutuskan

- Auth adalah permukaan keamanan: kesalahan kecil berarti lockout staf
  atau eskalasi peran. Biaya ini permanen, bukan sekali migrasi.
- VPS 2 GB yang sama sekarang sudah menjalankan panel, aplikasi,
  database pendamping, dan proxy. PostgreSQL tambahan harus diukur
  RAM dan disknya sebelum cutover, bukan diasumsikan muat.
- Backup off-site dan bukti restore sampai kini masih terbuka (N7).
  Memindahkan database ke VPS tanpa menutup N7 memindahkan failure
  domain, bukan menghilangkannya.
- Tidak ada lagi dashboard terkelola, advisor, atau pooler terkelola:
  semua itu menjadi tugas operator sendiri, tertulis sebagai runbook
  atau tidak sama sekali.

## Dua pertanyaan lain yang menyertai

### Cloudflare

Proyek ini saat ini tidak memakai Cloudflare sama sekali: DNS dan TLS
dipegang jalur VPS/Traefik, tidak ada WAF, Turnstile, atau cache CDN.
Dokumen ini tidak memutuskan adopsi Cloudflare. Penilaian awal yang
masih harus diadu dengan tujuh agen: Cloudflare paling relevan untuk
WAF dan rate limiting terkelola, Turnstile di form publik, dan
menyembunyikan origin; paling tidak relevan sebagai pengganti
database atau storage aplikasi. Urutan dan risiko interaksinya dengan
cookie subdomain `login.`/`portal.` dibahas terpisah.

### UI: Tailwind, shadcn, dan Radix

Fakta repo saat ini: `src/components/ui/` hanya berisi empat komponen
presentasi (badge, button, card, input), tidak ada satu pun pemakaian
Radix di `src/`, dan selebihnya UI dibangun langsung dengan Tailwind
di komponen fitur. Jadi pertanyaannya bukan "tambah Radix atau tidak"
secara umum, melainkan komponen interaktif komplek apa yang pertama
dibutuhkan (dialog, select, tabel data, grafik dashboard) dan
primitif mana yang dipilih saat itu. Penilaian awal: menambah Radix
hanya lewat pola shadcn per komponen saat dibutuhkan, bukan memasang
design system kedua secara serentak.

## Keputusan owner sebelum Fase 1

1. Lanjutkan migrasi ini sekarang, atau cukupkan pada Fase 1
   (query Drizzle) dan tunda sisanya?
2. Algoritma hash password final dan library sesi cookie yang dipakai.
3. Pooling database: tanpa pooler di awal, atau PgBouncer sejak hari
   pertama?
4. Jendela cutover dan lama soak sebelum Supabase dipensiunkan.
5. Adopsi Cloudflare: tidak sama sekali, DNS saja, atau DNS plus WAF
   dan Turnstile bertahap?
