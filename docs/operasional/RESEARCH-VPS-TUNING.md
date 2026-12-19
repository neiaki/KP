# Riset Tuning VPS 2 GB: Next.js 16 + Coolify + Postgres/Supabase

Dokumen riset untuk operator. Tujuannya satu: membuat VPS 2 GB yang
menjalankan Next.js 16 di Coolify (satu container aplikasi) dan
Postgres/Supabase bisa hidup ringan tanpa OOM. Semua angka MB di sini adalah
titik awal yang wajib diukur, bukan janji. Setiap klaim eksternal membawa URL
sumber primer, dan fakta repo membawa path berkasnya.

## Ringkasan

Fakta host dari audit repo: 1,9 GiB RAM, 465 MiB swap, 2 vCPU, disk 39 GB,
tidak ada batas resource container, dan ada enam OOM kill dalam 24 jam
(`docs/operasional/VPS-HARDENING.md` baris 17-32 dan 279-285). Build Next.js
butuh 1,5-2 GB RAM, jadi build tidak boleh jalan di host ini
(`Dockerfile` baris 1-7). Image aplikasi dibangun di GitHub Actions dan
Coolify hanya menarik tag `sha-<commit>` dari GHCR (`Dockerfile.coolify`
baris 34).

Kesimpulan utama:

- 2 GB cukup untuk Coolify plus satu container Next.js plus sedikit headroom.
  Itu sudah di tepi: Coolify sendiri mendokumentasikan minimum 2 core dan
  2 GB RAM ([Coolify: Start with Self-hosted](https://coolify.io/docs/start-with-self-hosted)).
- Supabase self-host penuh tidak muat di 2 GB. Supabase mendokumentasikan
  minimum 4 GB RAM, 2 core, dan 40 GB disk untuk semua komponennya
  ([Supabase: Self-Hosting with Docker](https://supabase.com/docs/guides/self-hosting/docker)).
  Repo ini sudah mencatat hal yang sama di
  `docs/operasional/MIGRASI-POSTGRES-VPS.md` baris 195.
- Postgres aplikasi sebaiknya tetap hosted Supabase seperti produksi
  sekarang. Kalau Postgres lokal ditambahkan ke host yang sama, anggaran
  aplikasi harus turun di bawah titik idle yang sehat. Tabel anggaran di
  bawah menunjukkan matematikanya.
- Tuning Postgres yang paling berdampak untuk host kecil adalah tiga hal:
  `work_mem` dan `autovacuum_work_mem` (memori yang bisa berlipat), lalu
  `max_connections` (satu proses per koneksi), bukan `shared_buffers`.
- Untuk Next.js, yang paling berdampak adalah membatasi image optimizer,
  mengecilkan cache di memori, dan memakai endpoint liveness yang murah
  untuk health check container, bukan readiness yang menyentuh database.

Urutan kerja yang disarankan: batas memori dan rotasi log dulu (murah,
tidak mengubah perilaku aplikasi), lalu health check, lalu tuning Postgres
kalau ada Postgres lokal, lalu swap/zram, terakhir image optimizer.

## 1. Angka setting per komponen

### 1.1 Keadaan sebenarnya repo ini

| Artefak | Fakta yang membatasi rekomendasi |
|---|---|
| `Dockerfile` baris 1-7 | Build Next.js butuh 1,5-2 GB RAM, jadi build tidak boleh di VPS. |
| `Dockerfile.coolify` baris 34 | Coolify hanya menarik image GHCR dengan tag `sha-<commit>`, bukan `latest`. Puncak deploy 200-300 MB. |
| `next.config.ts` baris 111-118 | Prarender build dibatasi 2 worker karena 7 worker membuat swap berat. Tidak ada efek ke runtime. |
| `next.config.ts` baris 125-169 | Header keamanan, `sw.js` no-store, foto `/products` dan `/payments` di-cache 1 hari. |
| `next.config.ts` baris 78-93 | Image optimizer melayani Supabase Storage dan Unsplash. |
| `src/app/api/health/ready/route.ts` | Readiness menyentuh database, pool, dan service role. Jawab 503 kalau tidak siap. `maxDuration` 10 detik. |
| `src/app/api/health/live/route.ts` | Liveness hanya membuktikan proses Node masih menjawab. `maxDuration` 5 detik. |
| `src/app/api/health/db-probe.ts` | Probe punya deadline 3 detik dan membuang klien yang menggantung. Komentarnya merujuk insiden 2026-09-27. |
| `scripts/atcell-watchdog.sh` baris 44-57 | Watchdog memanggil `/api/health/ready` tiap 5 menit, timeout 15 detik, notifikasi setelah 2 gagal berturut. |
| `docs/operasional/VPS-HARDENING.md` baris 306-311 | Titik awal `mem_limit` aplikasi 768m dan `cpus` 1.0 setelah pengukuran. |

### 1.2 Anggaran memori host 2 GB

Total yang bisa dipakai: 1,9 GiB kira-kira 1946 MiB (angka audit repo).
Angka per baris adalah perkiraan yang harus diverifikasi dengan
`docker stats --no-stream -a` dan `free -m`. Batas container adalah pembagian
zero-sum: menaikkan satu baris berarti memotong baris lain.

Skenario A, Supabase hosted seperti produksi sekarang, tanpa Postgres aplikasi
di VPS:

| Pemakai | Batas awal | Alasan |
|---|---|---|
| OS, kernel, Docker/containerd | 320 MiB (reserve) | Bukan container. Ukur dari `free -m` saat idle. |
| Coolify control plane (panel, Postgres internal, Redis, Soketi) | 512 MiB total | Audit repo: host menjalankan keempatnya (`VPS-HARDENING.md` baris 31-32). |
| Traefik | 96 MiB | Satu reverse proxy untuk semua trafik. |
| Container Next.js | 768 MiB | Titik awal repo setelah pengukuran (`VPS-HARDENING.md` baris 308). |
| Headroom | 250 MiB | Puncak deploy, SSH darurat, page cache yang bisa direklaim. |
| Jumlah batas | 1696 MiB | Sisa 250 MiB dari 1946 MiB. |

Skenario B, menambah Postgres lokal 512 MiB di host yang sama:

| Pemakai | Batas | Alasan |
|---|---|---|
| OS dan Docker | 320 MiB | Tetap. |
| Coolify control plane | 448 MiB | Sudah dipangkas. |
| Traefik | 96 MiB | Tetap. |
| Postgres lokal | 512 MiB | Profil A di 1.3. |
| Container Next.js | 512 MiB | Di bawah titik idle sehat yang dicatat repo, jadi berisiko. |
| Headroom | 58 MiB | Nyaris nol. |
| Jumlah | 1946 MiB | Tidak ada ruang untuk puncak. |

Dari matematika itu: Postgres 512 MiB di host yang sama memaksa aplikasi ke
512 MiB dan headroom ke 58 MiB. Itu bukan konfigurasi yang stabil. Pilihan
yang benar adalah tetap hosted Supabase, atau taruh Postgres/Supabase di VPS
terpisah, bukan di host yang sama dengan Coolify dan Next.js.

### 1.3 Batas memori per container (Docker dan Coolify)

Sintaks dan semantik swap: `--memory` mengatur RAM, `--memory-swap` mengatur
total RAM plus swap. Kalau keduanya disetel sama, container tidak punya akses
swap ([Docker: Resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)).
Nilai `--memory-swap` 0 diperlakukan sebagai unset oleh Docker
([Docker: Resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)).
Karena itu "jaga `memswap_limit` tetap 0" di `VPS-HARDENING.md` baris 322
tidak otomatis berarti tanpa swap. Kalau tujuannya benar-benar tanpa swap,
setel `memswap_limit` sama dengan `mem_limit`, bukan 0.

Coolify menyediakan batas CPU dan memori per aplikasi di menu Resource
Limits, dan nilai 0 berarti tanpa batas
([Coolify: Resource limits](https://coolify.io/docs/applications/configuration/resource-limits)).
Batas yang terlalu kecil justru membuat OOM lebih sering, hanya jadi lebih
terlihat (`VPS-HARDENING.md` baris 294).

| Container | `mem_limit` | `memswap_limit` | `cpus` | Catatan |
|---|---|---|---|---|
| Next.js app | 768m | 768m | 1.0 | Titik awal repo. Naikkan kalau puncak terukur melewatinya. |
| Traefik | 96m | 96m | 0.5 | Ukur; proxy kecil biasanya jauh di bawah ini. |
| Coolify panel | 256m | 256m | 0.5 | Angka awal, ukur. |
| Coolify Postgres | 192m | 192m | 0.5 | Database control plane, bukan database toko. |
| Coolify Redis | 96m | 96m | 0.25 | Cache dan queue. |
| Soketi | 96m | 96m | 0.25 | Realtime notifikasi Coolify. |
| PgBouncer (kalau ada) | 32m | 32m | 0.25 | Sangat kecil. |
| Postgres lokal (kalau ada) | 512m | 512m | 1.0 | Lihat 1.4. |

Kalau angka di atas dijumlah tanpa Postgres lokal: 1504 MiB batas container,
plus 320 MiB OS, sisa 122 MiB. Itu sudah ketat. Itu sebabnya Postgres lokal
tidak dianjurkan di host yang sama.

### 1.4 Postgres

Prinsip yang mendasari semua angka, langsung dari dokumentasi resmi:

- `shared_buffers` adalah memori shared untuk buffer. Untuk server database
  khusus dengan RAM 1 GB atau lebih, titik awal yang wajar adalah 25% RAM.
  Di bawah 1 GB, persentase lebih kecil dianjurkan agar OS punya ruang.
  Default biasanya 128 MB
  ([PostgreSQL: Resource Consumption](https://www.postgresql.org/docs/current/runtime-config-resource.html)).
  "Server khusus" adalah kata kuncinya: di host berbagi, 25% dihitung dari
  batas container, bukan dari 2 GB host.
- `work_mem` default 4 MB dan berlaku per operasi sort atau hash, bukan per
  query. Satu query kompleks bisa punya beberapa operasi sekaligus, dan
  beberapa sesi bisa berjalan bersamaan, jadi total bisa berkali-kali
  `work_mem` ([PostgreSQL: Resource Consumption](https://www.postgresql.org/docs/current/runtime-config-resource.html)).
- Operasi hash memakai `work_mem` dikali `hash_mem_multiplier`, default 2.0
  ([PostgreSQL: Resource Consumption](https://www.postgresql.org/docs/current/runtime-config-resource.html)).
- `maintenance_work_mem` default 64 MB untuk VACUUM dan CREATE INDEX. Saat
  autovacuum, memori ini bisa terpakai sampai `autovacuum_max_workers` kali
  ([PostgreSQL: Resource Consumption](https://www.postgresql.org/docs/current/runtime-config-resource.html)).
  `autovacuum_work_mem` default -1 berarti memakai `maintenance_work_mem`
  ([PostgreSQL: Resource Consumption](https://www.postgresql.org/docs/current/runtime-config-resource.html)).
- `autovacuum_max_workers` default 3
  ([PostgreSQL: Vacuuming](https://www.postgresql.org/docs/current/runtime-config-vacuum.html)).
- `effective_cache_size` hanya asumsi planner tentang ukuran disk cache.
  Parameter ini tidak berpengaruh ke ukuran shared memory yang dialokasikan
  ([PostgreSQL: Query Planning](https://www.postgresql.org/docs/current/runtime-config-query.html)).
- `max_connections` default biasanya 100, dan PostgreSQL mengukur beberapa resource
  langsung dari nilai itu, termasuk shared memory
  ([PostgreSQL: Connections](https://www.postgresql.org/docs/current/runtime-config-connection.html)).
  Setiap koneksi adalah proses backend tersendiri, dibuat oleh postmaster
  ([PostgreSQL: How Connections Are Established](https://www.postgresql.org/docs/current/connect-estab.html)).
- `wal_buffers` -1 berarti 1/32 dari `shared_buffers`, minimal 64 kB, maksimal
  satu WAL segment biasanya 16 MB
  ([PostgreSQL: Write Ahead Log](https://www.postgresql.org/docs/current/runtime-config-wal.html)).
- `max_wal_size` default 1 GB. Ini batas disk untuk WAL, bukan RAM
  ([PostgreSQL: Write Ahead Log](https://www.postgresql.org/docs/current/runtime-config-wal.html)).

#### Profil A: Postgres 512 MiB berdampingan dengan aplikasi

Ini profil untuk Postgres kecil yang hidup di host yang sama. Jangan dipakai
untuk database toko yang menanggung POS dan IMEI kecuali sudah diukur.

| Parameter | Nilai | Alasan dan matematika |
|---|---|---|
| `shared_buffers` | 128MB | 25% dari batas container 512 MiB. Sama dengan default, jadi tidak ada lonjakan baru. |
| `effective_cache_size` | 256MB | Setengah batas container. Hanya hint planner, alokasi 0. |
| `work_mem` | 2MB | Setengah default. 10 sesi aktif x 2 MB x 2 (hash) = 40 MB untuk satu operasi hash per sesi. |
| `hash_mem_multiplier` | 2.0 | Biarkan default. Menaikkan ini melipatgandakan pemakaian. |
| `maintenance_work_mem` | 48MB | VACUUM dan CREATE INDEX, satu per sesi. |
| `autovacuum_work_mem` | 24MB | 3 worker x 24 MB = 72 MB batas atas. Default -1 akan memakai 3 x 64 MB = 192 MB. |
| `autovacuum_max_workers` | 3 | Biarkan default, batasi lewat `autovacuum_work_mem`. |
| `max_connections` | 20 | Satu proses per koneksi. Dengan PgBouncer pool 10, 20 sudah longgar. |
| `temp_buffers` | 4MB | Per sesi, untuk tabel temporary. 20 sesi x 4 MB = 80 MB batas atas. |
| `wal_buffers` | -1 | Otomatis 1/32 x 128 MB = 4 MB, jauh di bawah cap 16 MB. |
| `max_wal_size` | 1GB (default) | Ini disk, bukan RAM. Ubah hanya setelah melihat frekuensi checkpoint. |

Hitungan kasar batas atas: 128 shared + 72 autovacuum + 48 maintenance
+ 40 work (10 sesi aktif) + 80 temp + baseline proses kira-kira 20 = 388 MB.
Masih di bawah 512 MB, dengan asumsi semua puncak tidak terjadi serentak.

#### Profil B: VPS 2 GB khusus Postgres

Kalau Postgres punya host sendiri dan aplikasi tidak tinggal di sana, angka
default dokumentasi lebih cocok.

| Parameter | Nilai | Alasan |
|---|---|---|
| `shared_buffers` | 512MB | 25% dari 2 GB, sesuai anjuran server khusus. |
| `effective_cache_size` | 1536MB | Hint planner, mengakui page cache OS. Tidak dialokasikan. |
| `work_mem` | 6MB | Naik dari default karena beban lebih terisolasi, tetap waspada perkalian. |
| `maintenance_work_mem` | 128MB | Dua kali default untuk vacuum dan index. |
| `autovacuum_work_mem` | 64MB | 3 worker x 64 MB = 192 MB, masih wajar di host khusus. |
| `max_connections` | 50 | Setengah default, tetap di atas kebutuhan pooler. |
| `wal_buffers` | -1 | Otomatis, dibatasi 16 MB. |

#### Autovacuum

Jangan dimatikan. Autovacuum memulihkan ruang baris yang dihapus atau
diupdate, memperbarui statistik planner, dan mencegah wraparound transaction
ID ([PostgreSQL: Routine Vacuuming](https://www.postgresql.org/docs/current/routine-vacuuming.html)).
Menonaktifkannya menukar memori kecil dengan tabel yang membengkak dan query
yang makin lambat. Batasi memori lewat `autovacuum_work_mem`, bukan dengan
mematikan worker.

### 1.5 Connection pooling dan PgBouncer

Latar: setiap koneksi Postgres adalah proses penuh, dan throughput turun
setelah jumlah koneksi melewati titik saturasi karena perebutan resource.
Karena itu mengurangi koneksi aktif dan mengantrekan permintaan bisa
menaikkan latency maupun throughput
([PostgreSQL wiki: Number Of Database Connections](https://wiki.postgresql.org/wiki/Number_Of_Database_Connections)).

PgBouncer:

| Setting | Nilai usulan | Default dokumentasi | Alasan |
|---|---|---|---|
| `pool_mode` | `transaction` | `session` | Server connection dilepas setelah transaksi selesai, bukan setelah client putus ([PgBouncer config](https://www.pgbouncer.org/config.html)). |
| `default_pool_size` | 10 | 20 | Jumlah server connection per pasangan user/database ([PgBouncer config](https://www.pgbouncer.org/config.html)). |
| `max_client_conn` | 50 | 100 | Client manusia dan aplikasi tidak butuh 100 ([PgBouncer config](https://www.pgbouncer.org/config.html)). |
| `min_pool_size` | 0 | 0 | Biarkan koneksi kosong ditutup saat idle. |
| `max_prepared_statements` | 100 kalau driver memakai prepared statement | 200 | Transaction mode butuh penanganan prepared statement ([PgBouncer config](https://www.pgbouncer.org/config.html)). |

Peringatan yang penting untuk repo ini:

- `pool_mode=transaction` melarang fitur session-level, jadi `SET`,
  advisory lock session, `LISTEN`, dan temporary table bisa hilang di tengah
  sesi ([PgBouncer config](https://www.pgbouncer.org/config.html)).
- Supabase shared pooler mode transaksi ada di port 6543 dan tidak mendukung
  prepared statement. Mode transaksi juga tidak mendukung query pipelining,
  dan `postgres.js` melakukan pipelining secara default
  ([Supabase: Connecting to Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres)).
  Driver repo ini adalah `postgres` (postgres.js), jadi kalau memakai pooler
  transaksi, pipelining dan prepared statement harus dimatikan di driver.
- Insiden 503 di repo ini disebabkan pool penuh oleh koneksi yang tidak pernah
  ditutup, bukan pool yang terlalu kecil. Menaikkan `DB_POOL_MAX` menambah
  tekanan ke pooler, bukan menguranginya
  (`docs/operasional/INCIDENT-503-POOLER.md` baris 343-344).

Kapan PgBouncer layak: banyak proses atau container yang membuka koneksi ke
satu Postgres kecil. Untuk satu container Next.js dengan pool internal,
PgBouncer menambah satu hop tanpa manfaat besar, kecuali `max_connections`
Postgres ditekan sangat rendah.

### 1.6 Supabase

- Self-host penuh: minimum 4 GB RAM, 2 core, 40 GB SSD untuk semua komponen.
  Kalau tidak butuh Realtime, Storage, imgproxy, atau Edge Functions, layanan
  terkait boleh dihapus dari compose untuk menurunkan kebutuhan
  ([Supabase: Self-Hosting with Docker](https://supabase.com/docs/guides/self-hosting/docker)).
  Repo ini memakai Auth dan Storage, jadi memangkas layanan itu bukan pilihan
  gratis.
- Pooler: port 5432 untuk koneksi langsung atau session mode, port 6543 untuk
  transaction mode ([Supabase: Connecting to Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres)).
- Untuk backend persisten seperti container ini, Supabase sendiri
  merekomendasikan direct connection, bukan transaction pooler
  ([Supabase: Connecting to Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres)).
- Di 2 GB, jalur yang masuk akal adalah Supabase hosted (kondisi produksi
  sekarang) atau Postgres polos plus layanan yang benar-benar dipakai, bukan
  Supabase self-host penuh.

### 1.7 Docker, Coolify, dan health check

Default health check Docker: `--interval` 30s, `--timeout` 30s,
`--start-period` 0s, `--retries` 3. Container baru dianggap `unhealthy`
setelah 3 kegagalan berturut
([Dockerfile reference: HEALTHCHECK](https://docs.docker.com/reference/dockerfile/)).

Restart policy hanya berlaku setelah container berhasil start, yang berarti
hidup minimal 10 detik, dan `on-failure` bisa dibatasi `max-retries`
([Docker: Start containers automatically](https://docs.docker.com/engine/containers/start-containers-automatically/)).
Status `unhealthy` dari health check bukan exit code, jadi Docker sendiri
tidak me-restart container karenanya. Coolify memakai health check sebagai sinyal
readiness untuk routing dan rolling update
([Coolify: Health Checks](https://coolify.io/docs/applications/configuration/health-checks)).

Untuk repo ini:

| Setting Coolify | Nilai usulan | Alasan |
|---|---|---|
| Check type | HTTP | Container punya `curl` di image runtime (`Dockerfile` baris 74-82). |
| Path health check container | `/api/health/live` | Selalu 200 selama proses Node hidup. Tidak menyentuh DB. |
| Start period | 60s | Beri waktu Next.js boot dan koneksi DB pertama sebelum kegagalan dihitung. |
| Interval | 30s | Default Docker, cukup. |
| Timeout | 5s | Lebih besar dari deadline probe 3 detik, lebih kecil dari `maxDuration` 10 detik. |
| Retries | 5 | Tahan gangguan DB singkat tanpa menandai container mati. |
| Path untuk watchdog dan deploy gate | `/api/health/ready` | Ini yang benar-benar menguji Supabase, schema, service role, dan pool. |

Alasannya: `/api/health/ready` bisa menjawab 503 saat database lambat atau
pool penuh (`src/app/api/health/ready/route.ts` baris 43-52), dan probe-nya
punya deadline 3 detik (`src/app/api/health/db-probe.ts`). Kalau 503 dipakai
sebagai health check container dengan retry pendek, gangguan database berubah
menjadi container yang dianggap mati dan diganti, yaitu restart loop yang
memperburuk insiden. Coolify mendokumentasikan bahwa health check dashboard
menggantikan `HEALTHCHECK` dari Dockerfile
([Coolify: Health Checks](https://coolify.io/docs/applications/configuration/health-checks)).

Graceful shutdown: Next.js menyarankan SIGINT atau SIGTERM lalu masa drain 10-30
detik agar request dan callback `after()` selesai
([Next.js: Self-hosting](https://nextjs.org/docs/app/guides/self-hosting)).
Pastikan stop timeout container tidak memotong drain itu.

### 1.8 Rotasi log

| Sumber log | Default | Setelan usulan | Dampak |
|---|---|---|---|
| Docker `json-file` | Tanpa rotasi. Docker mempertahankannya untuk kompatibilitas ([Docker: Logging](https://docs.docker.com/engine/logging/configure/)). | Ganti ke driver `local`, atau `max-size=10m`, `max-file=3`. | Maksimal 30 MB per container, bukan tumbuh tanpa batas. Container lama harus dibuat ulang. |
| journald | `SystemMaxUse` default 10% ukuran filesystem, di-cap 4 GB ([journald.conf](https://www.freedesktop.org/software/systemd/man/latest/journald.conf.html)). | `SystemMaxUse=300M`, `RuntimeMaxUse=100M`. | Di disk 39 GB, default bisa memakan hampir 4 GB. |
| Traefik access log | Tidak dirotasi sendiri. Traefik membuka ulang berkas pada sinyal USR1 agar logrotate bisa bekerja ([Traefik: Logs and Access Logs](https://doc.traefik.io/traefik/reference/install-configuration/observability/logs-and-accesslogs/)). | Sudah dirotasi harian, `rotate 7`, `maxsize 100M` (`VPS-HARDENING.md` baris 410-425). Bisa diturunkan ke 50M. | Batas keras sekitar 700 MB sekarang. |
| Traefik own log | `log.maxSize` default 100 MB, rotasi sendiri ([Traefik: Logs and Access Logs](https://doc.traefik.io/traefik/reference/install-configuration/observability/logs-and-accesslogs/)). | Biarkan atau turunkan. | Kecil. |
| Watchdog | Tanpa rotasi di skrip. | Tambah logrotate untuk `/var/log/atcell-watchdog.log`. | Tumbuh saat insiden panjang; skrip mencatat ulang tiap 30 menit selama outage (`scripts/atcell-watchdog.sh` baris 55-57). |

### 1.9 Docker prune

`docker system prune` menghapus container berhenti, network tidak terpakai,
image dangling, dan build cache. Build cache selalu ikut terhapus
([Docker: system prune](https://docs.docker.com/reference/cli/docker/system/prune/)).
Opsi `-a` menghapus semua image yang tidak dipakai, dan `--volumes` menghapus
volume anonymous ([Docker: system prune](https://docs.docker.com/reference/cli/docker/system/prune/)).

Rekomendasi: mingguan `docker system prune -f` tanpa `-a` dan tanpa
`--volumes`. `-a` menghapus image lama yang mungkin dibutuhkan untuk rollback
cepat (`VPS-HARDENING.md` baris 466-467). Build terjadi di GitHub Actions,
jadi build cache di VPS seharusnya kecil; sekitar 930 MB reklamabel tercatat di
`VPS-HARDENING.md` baris 427-428.

### 1.10 Traefik

- Access log sudah JSON, tanpa body dan header, dan dirotasi eksternal
  (`VPS-HARDENING.md` baris 339-347). Jangan menambah field header; default
  header access log adalah `drop` ([Traefik: Logs and Access Logs](https://doc.traefik.io/traefik/reference/install-configuration/observability/logs-and-accesslogs/)).
- Kalau middleware buffering dipakai, body di atas `memRequestBodyBytes`
  ditulis ke disk, bukan ditahan di memori. Default ambang memori 1 MB
  ([Traefik: Buffering](https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/buffering/)).
  Repo ini menerima upload Server Action sampai 6 MB (`next.config.ts` baris
  120-121), jadi setel `maxRequestBodyBytes` 6 MB dan biarkan ambang memori
  1 MB. Tanpa itu, beberapa upload bersamaan bisa menahan puluhan MB di heap Traefik.

### 1.11 Next.js

| Setting | Nilai usulan | Default | Alasan |
|---|---|---|---|
| `cacheMaxMemorySize` | 25 MB | 50 MB ([Next.js: cacheMaxMemorySize](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheMaxMemorySize)) | Cache in-memory per instance server menyimpan halaman, respons route, dan gambar teroptimasi. 25 MB menghemat 25 MB dengan biaya lebih banyak baca disk. |
| `images.deviceSizes` | 640, 1080, 1920 | 8 lebar default 640 sampai 3840 ([Next.js: Image](https://nextjs.org/docs/app/api-reference/components/image)) | Setiap varian adalah kerja sharp dan berkas cache. Toko ini tidak butuh 3840. |
| `images.imageSizes` | 64, 128, 256, 384 | 7 nilai default ([Next.js: Image](https://nextjs.org/docs/app/api-reference/components/image)) | Mengurangi jumlah varian srcset. |
| `images.formats` | biarkan `image/webp` | webp | AVIF memakan waktu encode 50% lebih lama ([Next.js: Image](https://nextjs.org/docs/app/api-reference/components/image)). Di 2 vCPU itu tukar yang buruk. |
| `images.minimumCacheTTL` | biarkan 14400 detik | 4 jam ([Next.js: Image](https://nextjs.org/docs/app/api-reference/components/image)) | Tidak ada mekanisme invalidasi. Menahan TTL rendah lebih aman daripada cache gambar basi. Pantau `.next/cache/images`. |
| `images.unoptimized` | pertimbangkan untuk gambar Supabase | false ([Next.js: Image](https://nextjs.org/docs/app/api-reference/components/image)) | Kalau Supabase Storage sudah bisa transform, optimizer lokal tidak perlu kerja ekstra. |
| `NODE_OPTIONS` runtime | `--max-old-space-size=512` setelah diukur | tidak ada | `--max-old-space-size` membatasi old space V8 ([Node.js CLI](https://nodejs.org/api/cli.html)). Heap V8 yang besar di container 768 MB berakhir OOMKilled. Jangan pasang sebelum melihat puncak RSS. |

Catatan sharp: pada glibc Linux, allocator default kurang cocok untuk proses multithread dengan banyak alokasi kecil, dan sharp membatasi concurrency saat mendeteksinya. jemalloc dianjurkan untuk mengurangi fragmentasi
([sharp: Installation](https://sharp.pixelplumbing.com/install/)). Itu butuh paket tambahan, jadi minta konfirmasi dulu.

Header cache: aset `/_next/static` yang ber-hash selalu `public, max-age=31536000, immutable` dan tidak bisa ditimpa lewat `next.config`. Header `Cache-Control` lain baru bisa diatur untuk respons lain
([Next.js: headers](https://nextjs.org/docs/app/api-reference/config/next-config-js/headers)).
Jangan menaruh cache panjang di HTML. Halaman publik repo ini sudah Server Component dengan snapshot 60 detik di memori proses.

### 1.12 Kernel, swap, dan zram

| Parameter | Nilai usulan | Alasan |
|---|---|---|
| `vm.overcommit_memory` | 0 (default) | Mode 0 menolak overcommit yang jelas; mode 1 berpura-pura memori selalu cukup sampai benar-benar habis; mode 2 bisa membuat `fork` gagal ([Kernel: sysctl vm](https://docs.kernel.org/admin-guide/sysctl/vm.html)). Jangan ubah ke 1 untuk "menghilangkan OOM", itu hanya menunda. |
| `vm.overcommit_ratio` | tidak dipakai | Hanya berlaku di mode 2 ([Kernel: sysctl vm](https://docs.kernel.org/admin-guide/sysctl/vm.html)). |
| `vm.swappiness` | 60 (default) kalau zram; 10-30 kalau swap disk | Untuk swap in-memory seperti zram, nilai di atas 100 boleh dipertimbangkan. Untuk swap disk, halaman anonim acak di disk lebih lambat dari page cache ([Kernel: sysctl vm](https://docs.kernel.org/admin-guide/sysctl/vm.html)). Ukur sebelum mengubah. |
| zram disksize | 1024-2048 MB | Tidak ada gunanya membuat zram lebih besar dari dua kali RAM karena rasio kompresi yang diharapkan sekitar 2:1 ([Kernel: zram](https://docs.kernel.org/admin-guide/blockdev/zram.html)). |
| zram algorithm | lz4 | zstd mengompres lebih baik tapi lebih mahal di 2 vCPU. Bandingkan setelah diukur. |
| zram priority | 100, disk swap 10 | zram dipakai dulu, swap disk jadi cadangan. |

zram bukan tambahan RAM. Ia memakai RAM untuk menyimpan halaman terkompresi, jadi ia mengurangi tekanan swap disk dengan biaya CPU
([Kernel: zram](https://docs.kernel.org/admin-guide/blockdev/zram.html)).
Di 2 vCPU, kompresi lz4 lebih realistis daripada zstd sampai diukur.

OOM dengan batas container menjadi lebih mudah diatribusikan: Docker mencatat `OOMKilled=true` pada container yang kena, bukan membunuh proses acak di host (`VPS-HARDENING.md` baris 287-292; [Docker: Resource constraints](https://docs.docker.com/engine/containers/resource_constraints/)).

## 2. Quick wins berisiko rendah

Semua di bawah ini tidak mengubah logika aplikasi dan bisa dibalik.

| Urutan | Tindakan | Risiko | Hasil |
|---|---|---|---|
| 1 | Set `log-opts` Docker `max-size=10m`, `max-file=3` atau driver `local`. | Nyaris nol. Container dibuat ulang saat deploy. | Disk berhenti tumbuh tanpa batas ([Docker: Logging](https://docs.docker.com/engine/logging/configure/)). |
| 2 | Set `SystemMaxUse=300M` dan `RuntimeMaxUse=100M` di journald. | Nyaris nol. Log lama terhapus. | Mengembalikan sampai kira-kira 3,6 GB disk potensial ([journald.conf](https://www.freedesktop.org/software/systemd/man/latest/journald.conf.html)). |
| 3 | Health check Coolify ke `/api/health/live`, start period 60s, retries 5. | Rendah. Butuh deploy ulang setting Coolify. | Gangguan DB tidak lagi ditafsirkan sebagai container mati ([Coolify: Health Checks](https://coolify.io/docs/applications/configuration/health-checks)). |
| 4 | Set `mem_limit` dan `memswap_limit` sama untuk setiap container. | Rendah, setelah puncak diukur. | OOM jadi teratribusi dan swap container tidak memperpanjang proses tidak sehat. |
| 5 | Mingguan `docker system prune -f` tanpa `-a` dan `--volumes`. | Rendah. Container berhenti dan build cache terhapus. | Disk; sekitar 930 MB reklamabel tercatat di repo. |
| 6 | `cacheMaxMemorySize: 25MB` dan pangkas `deviceSizes`/`imageSizes`. | Rendah. Perlu deploy dan cek visual. | 25 MB heap yang tidak terpakai plus varian gambar lebih sedikit. |
| 7 | Tambah logrotate untuk `/var/log/atcell-watchdog.log`. | Nyaris nol. | Mencegah log insiden panjang menumpuk. |

## 3. Yang harus diukur dulu

Jangan mengubah angka berikut sebelum ada data. Setiap baris punya perintah
dan kriteria keputusan.

| Yang diukur | Perintah | Kriteria |
|---|---|---|
| Puncak RSS per container | `docker stats --no-stream --format '{{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' -a` | Set `mem_limit` di atas puncak, bukan di bawah rata-rata. Lihat `VPS-HARDENING.md` baris 296-311. |
| Swap aktif | `vmstat 1`, `free -h` | `si`/`so` terus non-nol saat idle berarti tekanan nyata; zram layak dicoba. |
| Atribusi OOM | `journalctl -k --since "7 days ago" \| grep -iE 'oom-kill\|killed process'` | Nama proses menentukan penyebab, jangan menaikkan limit buta. |
| Koneksi Postgres | `select count(*), state from pg_stat_activity group by state;` | Kalau puncak jauh di bawah `max_connections`, jangan naikkan. |
| Spill temp file | `select datname, temp_bytes from pg_stat_database;` | Kalau `temp_bytes` naik cepat, `work_mem` terlalu kecil atau query perlu index, bukan `work_mem` raksasa. |
| Cache hit ratio | `blks_hit / (blks_hit + blks_read)` di `pg_stat_database` | Di bawah 90% bisa berarti `shared_buffers` kecil, tapi cek dulu querynya. |
| Heap Node | RSS container dan `process.memoryUsage()` lewat log atau exec | Tentukan `--max-old-space-size` dari puncak, bukan angka 512 buta. |
| Image optimizer | `du -sh .next/cache/images`, CPU saat membuka katalog | Kalau CPU menyentuh 100% saat katalog dibuka, pangkas `deviceSizes` atau pakai loader eksternal. |
| Kebutuhan PgBouncer | Jumlah klien DB dari semua container | Kalau hanya satu container dengan pool kecil, PgBouncer belum layak. |
| Manfaat zram | Swap out, CPU system, latency p95 | Kalau CPU sudah >70% atau swap out turun tapi latency naik, zram tidak membantu. |
| Frekuensi checkpoint | Log Postgres `checkpoint complete` | Baru pertimbangkan `max_wal_size` setelah tahu frekuensinya. |

### Jebakan yang harus dihindari

- Menjalankan Supabase self-host penuh di 2 GB. Minimum resminya 4 GB
  ([Supabase](https://supabase.com/docs/guides/self-hosting/docker)).
- Memakai `mem_limit` di bawah puncak terukur. Itu membuat OOM lebih sering,
  hanya lebih terlihat (`VPS-HARDENING.md` baris 294).
- `docker system prune -a` atau `--volumes` di host produksi.
- Set `vm.overcommit_memory=1` untuk menyembunyikan OOM. Kernel tetap membunuh
  sesuatu saat memori habis ([Kernel: sysctl vm](https://docs.kernel.org/admin-guide/sysctl/vm.html)).
- Mematikan autovacuum.
- Menaikkan `DB_POOL_MAX` untuk mengatasi pool penuh
  (`INCIDENT-503-POOLER.md` baris 343-344).
- Mengaktifkan AVIF di 2 vCPU.
- Memberi `shared_buffers` 25% dari RAM host pada host berbagi. 25% itu anjuran
  untuk server database khusus ([PostgreSQL](https://www.postgresql.org/docs/current/runtime-config-resource.html)).
- Menaruh `/api/health/ready` sebagai health check container dengan retry pendek.

## 4. Daftar sumber

### PostgreSQL

1. https://www.postgresql.org/docs/current/runtime-config-resource.html
   shared_buffers, work_mem, hash_mem_multiplier, maintenance_work_mem,
   autovacuum_work_mem, huge_pages, parallel worker.
2. https://www.postgresql.org/docs/current/runtime-config-connection.html
   max_connections dan sizing shared memory.
3. https://www.postgresql.org/docs/current/runtime-config-query.html
   effective_cache_size hanya hint planner.
4. https://www.postgresql.org/docs/current/runtime-config-wal.html
   wal_buffers, max_wal_size.
5. https://www.postgresql.org/docs/current/runtime-config-vacuum.html
   autovacuum_max_workers, cost delay.
6. https://www.postgresql.org/docs/current/routine-vacuuming.html
   fungsi autovacuum.
7. https://www.postgresql.org/docs/current/connect-estab.html
   proses per koneksi.
8. https://wiki.postgresql.org/wiki/Tuning_Your_PostgreSQL_Server
   konteks tuning umum.
9. https://wiki.postgresql.org/wiki/Number_Of_Database_Connections
   alasan pooling.
10. https://www.pgbouncer.org/config.html
    pool_mode, default_pool_size, max_client_conn, prepared statements.

### Supabase

11. https://supabase.com/docs/guides/self-hosting/docker
    minimum 4 GB RAM, 2 core, 40 GB.
12. https://supabase.com/docs/guides/database/connecting-to-postgres
    port 6543 transaksi, batasan prepared statement dan pipelining.

### Next.js, Node, sharp

13. https://nextjs.org/docs/app/guides/self-hosting
    cache ISR di disk, graceful shutdown.
14. https://nextjs.org/docs/app/api-reference/components/image
    deviceSizes, imageSizes, formats, minimumCacheTTL, unoptimized.
15. https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheMaxMemorySize
    default 50 MB.
16. https://nextjs.org/docs/app/api-reference/config/next-config-js/headers
    Cache-Control aset immutable tidak bisa ditimpa.
17. https://nodejs.org/api/cli.html
    --max-old-space-size.
18. https://sharp.pixelplumbing.com/install/
    allocator glibc dan jemalloc.

### Docker, Coolify, Traefik

19. https://docs.docker.com/engine/containers/resource_constraints/
    memory limit, memory-swap, OOM.
20. https://docs.docker.com/engine/logging/configure/
    json-file tanpa rotasi, local driver.
21. https://docs.docker.com/reference/cli/docker/system/prune/
    apa yang dihapus prune.
22. https://docs.docker.com/reference/dockerfile/
    HEALTHCHECK dan default-nya.
23. https://docs.docker.com/engine/containers/start-containers-automatically/
    restart policy.
24. https://coolify.io/docs/start-with-self-hosted
    minimum 2 core, 2 GB RAM, 10 GB disk.
25. https://coolify.io/docs/applications/configuration/resource-limits
    batas CPU dan memori per aplikasi.
26. https://coolify.io/docs/applications/configuration/health-checks
    health check dashboard menggantikan HEALTHCHECK image.
27. https://doc.traefik.io/traefik/reference/install-configuration/observability/logs-and-accesslogs/
    rotasi access log lewat USR1, field dan filter.
28. https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/buffering/
    ambang buffer memori versus disk.

### Linux dan systemd

29. https://docs.kernel.org/admin-guide/sysctl/vm.html
    overcommit_memory, overcommit_ratio, swappiness.
30. https://docs.kernel.org/admin-guide/blockdev/zram.html
    disksize, algorithm, rasio kompresi, aktivasi swap.
31. https://www.freedesktop.org/software/systemd/man/latest/journald.conf.html
    SystemMaxUse default 10% dan cap 4 GB.

### Artefak repo

- `Dockerfile`, `Dockerfile.coolify`, `next.config.ts`
- `scripts/atcell-watchdog.sh`
- `src/app/api/health/ready/route.ts`, `src/app/api/health/live/route.ts`,
  `src/app/api/health/db-probe.ts`
- `docs/operasional/VPS-HARDENING.md`
- `docs/operasional/INCIDENT-503-POOLER.md`
- `docs/operasional/MIGRASI-POSTGRES-VPS.md`
