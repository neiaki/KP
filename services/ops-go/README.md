# atcell-ops (pilot Go, mode shadow)

Pilot satu binary Go untuk dua pekerjaan operasional yang sekarang
dijalankan shell di VPS:

| Subcommand | Menggantikan (belum) | Sifat |
|---|---|---|
| `atcell-ops watchdog` | `scripts/atcell-watchdog.sh` | Probe `/api/health/ready` tiap cron 5 menit, state machine ambang 2x gagal, ulang tiap 30 menit selama outage |
| `atcell-ops reaper` | `scripts/atcell-db-reaper.sh` | Cari backend pooler `ClientRead` bertransaksi lebih tua dari batas, terminasi lewat kandidat koneksi eksplisit/sesi/utama |
| `atcell-ops smoke deployment` | `scripts/smoke-deployment.mjs` | Periksa enam path publik pada base URL dengan aturan PASS/FAIL yang sama, termasuk lenient 503 untuk ready |
| `atcell-ops smoke render` | `scripts/smoke-render.mjs` | Nyalakan `next start` lokal, periksa status dan konten kunci lima halaman publik, matikan process group server |
| `atcell-ops smoke perf` | `scripts/perf-lighthouse.mjs` | Ukur Lighthouse 3x per halaman pada build lokal dan cetak tabel median Markdown yang sama |
| `atcell-ops restore-storage -verify` | `scripts/restore-storage.sh` mode verifikasi | Verifikasi checksum sidecar, dekripsi openssl, keamanan anggota tar, manifest, himpunan berkas, ukuran, dan SHA-256 per objek. Mode apply ditolak pilot |

**Skrip shell tetap kanonis dan tetap yang terjadwal.** Pilot ini tidak
menggantikan cron mana pun. Tujuan tahap ini membuktikan paritas: binary
Go dijalankan berdampingan dalam mode shadow, keluarannya dibandingkan
dengan skrip shell, dan hanya setelah paritas bersih pilot boleh
dipromosikan (keputusan terpisah, bukan otomatis).

## Pagar keselamatan pilot

- **Reaper selalu dry-run secara default.** Terminasi hanya terjadi bila
  `-live` diberikan DAN `REAPER_DRY_RUN` tidak bernilai `1`. Tanpa dua
  syarat itu reaper hanya menghitung dan melaporkan kandidat.
- **Watchdog shadow memakai direktori state terpisah.** Jangan arahkan
  `-state-dir` ke `/var/lib/atcell-watchdog` selama shell masih kanonis:
  dua penulis state akan saling menabrak. Untuk shadow pakai misalnya
  `/var/lib/atcell-watchdog-go-shadow`.
- **Tidak ada kredensial production baru.** Reaper pilot membaca
  `DATABASE_URL` / `REAPER_DATABASE_URL` dari environment yang diberikan
  operator secara eksplisit. Ia tidak membaca env container Coolify
  seperti shell (perbedaan yang disengaja, lihat di bawah), dan URL
  koneksi tidak pernah ditulis ke log.
- **Rollback = berhenti menjalankan binary.** Tidak ada migration, tidak
  ada service baru di Coolify, tidak ada perubahan pada aplikasi Next.
  Mematikan pilot tidak mengubah apa pun pada production.

## Perilaku yang dipertahankan identik dengan shell

- Format berkas state watchdog (`state`, `fails`, `incident`, `beat`)
  dan isi berkas incident (`mulai`, `kode`, `gagal_beruntun`, `url`,
  `dimulai_pada`).
- Format baris log: `<waktu UTC> <level> <pesan>` ke berkas log dan ke
  syslog lewat `logger -t atcell-watchdog` / `atcell-db-reaper`.
- Urutan kandidat reaper: eksplisit, sesi (port 6543 diganti 5432),
  utama. Hitung dan terminasi dalam satu koneksi dengan CTE materialized
  yang sama.
- Kode keluar reaper: 2 = URL tidak ditemukan, 3 = gagal hitung di semua
  mode (dry-run), 4 = gagal terminasi di semua mode (live).
- Notifikasi Telegram dari berkas env yang sama
  (`/root/.atcell-watchdog.env` secara default), token tidak masuk argv
  maupun log.

## Perbedaan yang disengaja dari shell

1. Reaper pilot tidak mengambil `DATABASE_URL` dari container Coolify via
   `docker inspect`. Operator menyediakan URL lewat environment.
2. Reaper pilot terhubung langsung dengan pgx murni Go (tanpa spawn
   `docker run postgres:17-alpine` per percobaan seperti shell), memakai
   simple protocol (`DefaultQueryExecMode = QueryExecModeExec`) karena
   prepared statement tidak aman di transaction pooling Supavisor.
3. Flag CLI eksplisit (`-state-dir`, `-log`, `-batas-menit`, dan
   sejenisnya) di samping default environment yang sama dengan shell.

## Menjalankan shadow

Build:

```bash
cd services/ops-go
go build -o /tmp/atcell-ops ./cmd/atcell-ops
/tmp/atcell-ops version
```

Watchdog shadow (state terpisah, log terpisah):

```bash
/tmp/atcell-ops watchdog \
  -state-dir /var/lib/atcell-watchdog-go-shadow \
  -log /var/log/atcell-watchdog-go-shadow.log
```

Reaper shadow (dry-run, hanya melaporkan):

```bash
DATABASE_URL='postgres://...' /tmp/atcell-ops reaper \
  -log /var/log/atcell-db-reaper-go-shadow.log
```

Bandingkan berkas log dan direktori state shadow dengan milik shell
selama minimal beberapa hari dan beberapa siklus outage/pulih yang nyata
sebelum membahas promosi. Satu perbedaan perilaku pada skenario yang sama
adalah alasan berhenti dan memperbaiki, bukan alasan melanjutkan.

## Smoke dan verifikasi restore

```bash
# Deployment terhadap situs live (read-only GET):
atcell-ops smoke deployment https://atcell.my.id

# Render terhadap production build lokal (butuh .next/BUILD_ID):
atcell-ops smoke render
atcell-ops smoke perf

# Verifikasi arsip Storage tanpa jaringan dan tanpa upload:
STORAGE_ARCHIVE=/path/atcell-storage-*.tar.enc \
STORAGE_PASSPHRASE_FILE=/root/.atcell-storage-passphrase \
  atcell-ops restore-storage
```

Verify restore memakai openssl eksternal untuk dekripsi supaya format
`.enc` tetap kompatibel dua arah dengan shell selama shadow, sedangkan
penanganan tar, manifest JSON, dan SHA-256 dilakukan Go murni. Flag
`-apply` selalu ditolak pilot dengan kode 2; apply tetap tugas skrip
shell sampai paritas verifikasi terhadap arsip production nyata terbukti.
Smoke render dan perf selalu mematikan process group `next start` yang
mereka nyalakan, termasuk saat pemeriksaan gagal.

## Test

```bash
cd services/ops-go
go vet ./...
go test ./...
```

Test mencakup state machine watchdog (run pertama, peringatan di bawah
ambang, transisi fail, pengulangan 30 menit, pulih membaca durasi sebelum
incident dihapus) dan pagar reaper (dry-run tidak pernah terminasi,
kandidat sesi/utama, kode keluar, redaksi kata sandi dari log).

## Kriteria lanjut atau berhenti

- Lanjut ke promosi hanya bila: output shadow cocok dengan shell pada
  skenario yang sama, tidak ada mismatch, dan `gofmt`/`go vet`/`go test`
  hijau di CI tanpa memperburuk durasi workflow yang ada.
- Berhenti bila: ada mismatch paritas yang tidak bisa dijelaskan, butuh
  kredensial production tambahan, atau binary harus menyentuh jalur
  mutasi aplikasi. Rollback selalu berarti kembali ke skrip shell.

## Build rilis dan pemasangan di VPS

Di folder ini `make check` menjalankan gofmt, vet, test, dan build.
`make checksum` mencetak SHA-256 binary untuk dicocokkan operator di
VPS sebelum dipasang. Versi binary (`atcell-ops version`) dicetak dari
SHA commit pendek lewat ldflags.

Pemasangan shadow memakai `deploy/install-shadow.sh`: tanpa flag ia
dry-run dan hanya mencetak rencana; `--apply` memasang binary ke
`/usr/local/bin/atcell-ops`, unit systemd bertanda `-go` ke
`/etc/systemd/system`, direktori state dan log shadow, serta template
`/root/.atcell-ops.env` kosong bila belum ada. Timer shadow hanya
menyala dengan `--enable-timers-shadow`. Cron shell tidak disentuh.

## Promosi ke production (cutover, keputusan terpisah)

Promosi bukan kelanjutan otomatis dari shadow. Urutannya:

1. Shadow bersih: tidak ada mismatch perilaku dengan shell pada
   skenario yang sama selama periode yang disepakati owner, dan reaper
   Go dry-run melaporkan kandidat yang sama dengan shell.
2. Backup keadaan sekarang: salin crontab dan direktori
   `/var/lib/atcell-watchdog` sebelum cutover.
3. Matikan hanya baris cron watchdog dan reaper shell di crontab VPS.
4. Arahkan unit Go ke direktori state dan log production yang sama
   dengan shell (ganti jalur shadow di unit), isi `DATABASE_URL` di
   `/root/.atcell-ops.env`, dan nyalakan timer Go.
5. Reaper live pertama tetap diawasi manual: jalankan satu kali
   dengan `--live` sambil melihat log, jangan langsung percaya timer.
6. Pantau satu siklus penuh (termasuk satu outage atau satu terminasi
   nyata bila terjadi) sebelum menyatakan promosi selesai.

Rollback promosi: matikan timer Go, kembalikan baris cron shell,
kembalikan state directory milik shell. Binary Go dan unitnya boleh
dibiarkan terpasang dalam keadaan mati; tidak ada data production yang
dimiliki binary pilot secara eksklusif.
