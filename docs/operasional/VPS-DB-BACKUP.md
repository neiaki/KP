# Backup Database At Cell di VPS

Status: aktif sejak 19 Desember 2026.

## Tujuan

Menyimpan salinan harian database produksi (Supabase) sebagai database
PostgreSQL lokal di VPS, supaya data tetap bisa dibaca dan dipulihkan saat
Supabase bermasalah. Ini **bukan failover penuh**: Auth dan Storage tetap
berada di Supabase, jadi aplikasi tidak bisa sekadar diarahkan ke database
lokal. Rencana pindah penuh ada di `MIGRASI-POSTGRES-VPS.md`.

## Lokasi dan jadwal

| Hal | Nilai |
| --- | --- |
| Skrip | `/home/ubuntu/atcell-backup/backup-atcell.sh` (mode 700) |
| Arsip dump | `/home/ubuntu/atcell-backup/dumps/atcell-*.dump` (7 terakhir) |
| Log | `/home/ubuntu/atcell-backup/dumps/backup.log` |
| Jadwal | cron user `ubuntu`, setiap hari 02:15 |
| Database target | `atcell_backup` di container `postgres:18-alpine` |

## Cara kerja

1. `DATABASE_URL` dibaca dari environment container aplikasi At Cell. Nilainya
   hanya diteruskan lewat stdin ke `pg_dump`, tidak pernah menjadi argumen
   proses atau ditulis ke log.
2. `pg_dump` berjalan di dalam container Postgres (client 18.6 bisa membaca
   server yang lebih lama) dan menghasilkan dump terkompresi.
3. Dump disalin ke host sebagai arsip, lalu di-restore ke database
   `atcell_backup` dengan `--clean --if-exists --no-owner --no-privileges`.
   Error objek khusus Supabase (extension, policy, role) dicatat ke
   `restore-*.log`, bukan dianggap fatal.
4. Verifikasi: jumlah baris `profiles`, `products`, `inventory_units`,
   `transactions`, dan `service_tickets` di sumber harus sama dengan target.
   Skrip keluar dengan kode 1 bila berbeda.
5. Dump dan log restore lama dirotasi, hanya 7 terakhir yang disimpan.

Container tidak ditulis sebagai ID statis karena nama container aplikasi
berganti setiap deploy. Aplikasi ditemukan dari label host `atcell.my.id`,
dan container restore dari image `postgres:18-alpine`. Keduanya bisa
di-override lewat env `APP_CONTAINER` dan `RESTORE_CONTAINER`.

## Pemeriksaan manual

```bash
ssh vpsubuntu 'tail -20 /home/ubuntu/atcell-backup/dumps/backup.log'
ssh vpsubuntu 'docker exec -it $(docker ps -q --filter ancestor=postgres:18-alpine | head -1) psql -U postgres -d atcell_backup -c "select count(*) from public.products"'
```

## Restore manual dari dump

```bash
ssh vpsubuntu
cd /home/ubuntu/atcell-backup/dumps
docker exec -i $(docker ps -q --filter ancestor=postgres:18-alpine | head -1) \
  pg_restore --clean --if-exists --no-owner --no-privileges -d atcell_backup < atcell-YYYYMMDD-HHMMSS.dump
```

## Batasan yang diketahui

- Backup ini hanya database. File Storage Supabase tidak ikut (lihat skrip
  backup storage di repo untuk jalur itu).
- Database lokal tidak menerima replikasi berjalan; isinya adalah titik
  snapshot terakhir dari dump harian.
- Kalau container Postgres restore dibuat ulang, database `atcell_backup`
  hilang bersama volume lama; jalankan skrip sekali untuk membuatnya lagi.
