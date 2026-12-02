# Insiden 503 "no available server": Pooler Supavisor Macet

Panduan diagnosis dan pemulihan untuk `atcell.my.id` yang membalas 503
`no available server` karena koneksi database menumpuk di Supavisor.

Dokumen ini ditulis dari insiden 2 Desember 2026. Situs down 53,9 jam. Gejala,
penyebab, dan langkah pemulihannya sudah diverifikasi langsung di production.

## Ringkasan cepat

Kalau situs membalas 503 dengan body `no available server`, jangan panik dan
jangan langsung restart database. Itu pesan Traefik: tidak ada container
aplikasi yang dianggap sehat. Penyebab paling sering di proyek ini adalah
**pool koneksi Supavisor penuh oleh koneksi yang tidak pernah ditutup**.

Gejala khas:

- `curl -I https://atcell.my.id/` menghasilkan `503` dan body
  `no available server`.
- `/api/health/live` juga 503 dari luar, padahal aplikasinya hidup.
- Container aplikasi berstatus `unhealthy`, `FailingStreak` besar.
- Log container memuat
  `(ECHECKOUTTIMEOUT) unable to check out connection from the pool after 60000ms in Transaction mode`.
- Reaper di `/var/log/atcell-db-reaper.log` juga gagal konek dengan error yang
  sama.

Yang **bukan** penyebab di insiden ini: disk penuh, RAM habis, OOM, container
crash, atau DNS. Disk 42%, tidak ada `OOMKilled`, `RestartCount=0`, dan
conntrack hanya 532 dari 65536.

## Analogi

Bayangkan warung dengan 15 meja dan satu pramusaji. Setiap pelanggan yang
duduk harus dicatat di buku pesanan. Suatu hari 15 pelanggan memesan, makanan
sudah diantar, lalu mereka pergi tanpa bilang dan tanpa menutup mejanya.
Pramusaji menganggap semua meja masih terisi. Pelanggan baru yang datang
menunggu 60 detik, lalu pulang. Papan "buka" di depan warung akhirnya dicabut,
dan tulisan di pintu berubah jadi "no available server".

Petugas kebersihan (reaper) datang tiap lima menit untuk menutup meja yang
ditinggal. Masalahnya, ia butuh satu meja untuk meletakkan daftar meja yang
harus dibersihkan. Karena semua meja penuh, ia ikut menunggu di depan. Itulah
deadlock-nya.

Jalan keluarnya: petugas masuk lewat pintu belakang yang khusus staf (mode
session, port 5432), menutup meja yang benar-benar kosong, lalu membuka lagi
warungnya.

Analogi kedua: jalan tol dengan 15 gerbang. Mobil sudah lewat, tapi palang
tidak turun. Mobil berikutnya antre di belakang. Petugas yang mau memperbaiki
palang harus lewat gerbang yang sama, jadi ikut macet. Ada jalur khusus
petugas yang tidak dipakai mobil biasa.

## Apa yang terjadi

Semua waktu di bawah memakai WIB (UTC+7).

| Waktu | Kejadian |
|---|---|
| 30 Nov 05:00 | Reaper menemukan dan membunuh 13 backend `ClientRead` yang macet. Pool sempat lega. |
| 30 Nov 05:34 | Log aplikasi: `dbBatch langkah 0 lewat 10000 ms tanpa jawaban`. Query mulai menggantung. |
| 30 Nov 05:36 | `57014 canceling statement due to statement timeout` muncul sebagai unhandled rejection. |
| 30 Nov 05:51 | `ECHECKOUTTIMEOUT` pertama. Pool transaction penuh. |
| 30 Nov 07:01 | Reaper mulai gagal konek setiap lima menit. Ia memakai pool yang sama yang sedang penuh. |
| 2 Des 11:45 | Pemulihan manual: 15 backend diterminasi lewat mode session 5432, container di-restart. |
| 2 Des 11:50 | Watchdog mencatat `PULIH` setelah 3235 menit sakit (53,9 jam). |

Urutan penyebabnya:

1. Ada gelombang query lambat. `dbBatch` memotong langkah di 10 detik, sedangkan
   `statement_timeout` PostgreSQL memotong query di 8 detik.
2. Query yang dipotong meninggalkan respons error di socket. Klien tidak
   membacanya karena promise-nya sudah ditinggalkan. Di sisi Supavisor, backend
   tetap `active` dengan `wait_event = ClientRead` dan transaksi masih terbuka.
3. Koneksi seperti itu tidak pernah dikembalikan ke pool. Setelah cukup banyak,
   seluruh slot transaction pool (port 6543) habis.
4. `/api/health/ready` tidak bisa checkout koneksi, jadi menjawab 503.
5. Docker menandai container unhealthy, lalu Traefik menghentikan seluruh
   routing. Semua path, termasuk `/api/health/live`, dibalas
   `no available server`.
6. Reaper terjadwal ikut gagal karena mencoba masuk lewat pool yang penuh.
   Inilah yang membuat outage berlangsung dua hari, bukan dua menit.

Kenapa koneksi bisa ditinggalkan? Ini bagian yang belum 100% terbukti, tetapi
bukti yang ada mengarah ke dua hal:

- **Bug driver `postgres` 3.4.9 (N16).** Query internal `fetchArrayTypes()`
  untuk membaca tipe kolom dijalankan tanpa `await`/`catch`. Saat
  `statement_timeout` memotong query itu, promise-nya menjadi unhandled
  rejection dan koneksinya ditinggalkan dalam keadaan setengah mati.
- **Preview Vercel memakai `DATABASE_URL` production (N8).** Pool aplikasi
  dibatasi 12 koneksi, tetapi saat insiden ada 15 backend macet. Angka itu
  lebih besar dari pool satu container, jadi ada klien lain yang ikut memakai
  database production.

Keduanya masih ada di backlog. Reaper memendekkan outage, bukan menghapus
penyebabnya.

## Cara mendiagnosis

Semua perintah dijalankan dari komputer Anda, kecuali yang ditandai "di VPS".
Akses VPS memakai `ssh vpsubuntu`. Jalankan blok diagnosis dan pemulihan di
sesi SSH yang sama supaya variabel `$C` dan `$TMP` tetap ada.

### 1. Pastikan ini masalah Traefik, bukan DNS

```bash
curl -sS -i https://atcell.my.id/ | head -20
curl -sS -i https://atcell.my.id/api/health/live | head -20
```

Kalau body-nya `no available server`, Traefik hidup tetapi tidak punya backend
sehat. Kalau timeout total, curigai DNS atau VPS mati.

### 2. Cek container aplikasi (di VPS)

```bash
ssh vpsubuntu
docker ps -a --filter "label=coolify.applicationUuid=mebqjoh2ne1y3vt6jqryvvu9" \
  --format '{{.Names}} | {{.Status}} | {{.Image}}'
```

Yang benar: satu baris `Up ... (healthy)`. Kalau `unhealthy`, lanjut.

Simpan nama container ke variabel supaya perintah berikutnya pendek:

```bash
C=$(docker ps -q --filter "label=coolify.applicationUuid=mebqjoh2ne1y3vt6jqryvvu9" | head -1)
echo "$C"
```

### 3. Baca health check dan log

```bash
docker inspect --format '{{json .State.Health}}' "$C" | head -c 2000
docker logs --tail 100 "$C" 2>&1 \
  | grep -E "ECHECKOUTTIMEOUT|ClientRead|statement timeout|unhandledRejection" \
  | tail -20
```

Kalau muncul `ECHECKOUTTIMEOUT`, masalahnya pool penuh. Kalau muncul
`ECONNREFUSED` atau DNS, masalahnya lain.

Catatan: health check Coolify memakai
`curl ... /api/health/ready || wget ...`. `wget` tidak ada di image, jadi
`wget: not found` di log health bukan penyebab. Itu fallback yang memang gagal.

### 4. Hitung backend yang macet lewat mode session

Ini langkah kuncinya. `DATABASE_URL` aplikasi memakai port 6543 (transaction
mode) yang sedang penuh. Supavisor punya pool terpisah di port 5432 (session
mode), dan aplikasi tidak memakainya.

```bash
TMP=$(mktemp -d); chmod 700 "$TMP"
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$C" \
  | grep -m1 '^DATABASE_URL=' \
  | sed -E 's#:6543/#:5432/#' > "$TMP/env"
chmod 600 "$TMP/env"

docker run --rm -i --env-file "$TMP/env" postgres:17-alpine \
  sh -c 'psql "$DATABASE_URL" -tAf -' <<'SQL'
select backend_type, state, wait_event, count(*)
  from pg_stat_activity
 group by 1, 2, 3
 order by 4 desc;

select 'macet=' || count(*)
  from pg_stat_activity
 where backend_type = 'client backend'
   and wait_event = 'ClientRead'
   and xact_start is not null
   and xact_start < now() - interval '5 minutes';
SQL
```

Kalau hasil `macet` lebih dari 0, penyebabnya terkonfirmasi. Jangan hapus
`$TMP` dulu, masih dipakai di langkah pemulihan.

Kalau koneksi 5432 juga gagal, pakai SQL Editor Supabase (koneksi direct) atau
isi `REAPER_DATABASE_URL` dengan connection string direct
`db.<project-ref>.supabase.co:5432`.

### 5. Cek reaper dan watchdog

```bash
sudo tail -20 /var/log/atcell-db-reaper.log
sudo tail -10 /var/log/atcell-watchdog.log
```

Kalau reaper mencatat `ECHECKOUTTIMEOUT`, ia terjebak di pool yang sama.
Itulah yang membuat outage panjang.

## Cara memulihkan

### Langkah 1: bersihkan backend yang macet

Cara paling aman: jalankan reaper versi terbaru. Ia mencoba mode session lebih
dulu, menghitung dan membunuh dalam satu koneksi.

```bash
sudo /usr/local/bin/atcell-db-reaper
sudo tail -5 /var/log/atcell-db-reaper.log
```

Yang diharapkan:

```text
Reaper membunuh 15 dari 15 backend pooler yang menunggu client (batas 5 menit, koneksi mode sesi).
```

Kalau reaper belum versi terbaru, atau masih gagal, jalankan SQL manual berikut
memakai `$TMP/env` dari langkah diagnosis:

```bash
docker run --rm -i --env-file "$TMP/env" postgres:17-alpine \
  sh -c 'psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAf -' <<'SQL'
with kandidat as materialized (
  select pid
  from pg_stat_activity
  where backend_type = 'client backend'
    and wait_event = 'ClientRead'
    and xact_start is not null
    and xact_start < now() - interval '5 minutes'
    and pid <> pg_backend_pid()
)
select pg_terminate_backend(pid) from kandidat;
SQL
```

Jangan menurunkan interval ke beberapa detik. Jangan membunuh semua sesi.
Kriteria `ClientRead` + transaksi terbuka + umur lebih dari 5 menit sudah
cukup sempit.

Kalau `pg_terminate_backend` error karena ada PID yang keburu hilang, ulangi
sekali. Itu balapan kecil, bukan kegagalan besar.

### Langkah 2: restart container aplikasi

Restart saja tidak menyelesaikan masalah sebelum backend dibersihkan, karena
Supavisor menahan backend di sisi server. Setelah langkah 1 selesai:

```bash
docker restart -t 15 "$C"
```

Kalau Coolify membuat ulang container dengan nama baru, ambil ulang:

```bash
C=$(docker ps -q --filter "label=coolify.applicationUuid=mebqjoh2ne1y3vt6jqryvvu9" | head -1)
```

### Langkah 3: verifikasi

```bash
for i in $(seq 1 12); do
  sleep 5
  code=$(docker exec "$C" curl -s -o /dev/null -w '%{http_code}' \
    http://localhost:3000/api/health/ready || true)
  echo "t+$((i*5))s ready=$code"
  [ "$code" = "200" ] && break
done

curl -s http://localhost:3000/api/health/ready; echo
curl -s -o /dev/null -w 'root=%{http_code}\n' https://atcell.my.id/
curl -s -o /dev/null -w 'id=%{http_code}\n' https://atcell.my.id/id
```

`root` boleh 307 atau 200. Yang penting `/id` 200 dan health `ready`.

Cek etalase tidak kosong:

```bash
curl -s https://atcell.my.id/id/catalog \
  | sed -e 's/<[^>]*>//g' | tr -s ' ' \
  | grep -oE "[0-9]+ unit, harga" | head
```

Angka harus lebih dari 0. Kalau 0, database terjangkau tetapi snapshot gagal
dibaca. Lihat bagian "Verifikasi etalase di HTML" di
`docs/DEPLOYMENT-REDUNDANCY.md`.

### Langkah 4: bersihkan berkas sementara

```bash
rm -rf "$TMP"
```

## Pencegahan

### Sudah terpasang

- Reaper tiap lima menit di `/etc/cron.d/atcell-db-reaper`.
- Reaper versi baru mencoba `REAPER_DATABASE_URL`, lalu mode session 5432, lalu
  `DATABASE_URL` asli.
- Hitung dan terminasi dalam satu koneksi, jadi tidak ada checkout kedua yang
  bisa gagal saat pool hampir penuh.
- Ambang bawaan 5 menit, bukan 30 menit, supaya koneksi macet dibersihkan
  sebelum pool penuh.
- Watchdog tiap lima menit mencatat status ke
  `/var/log/atcell-watchdog.log`.
- Sentry uptime email aktif (alert `6352978`).
- Test `tests/reaper-durability.test.ts` menjaga fallback mode session dan
  terminasi satu koneksi.

### Yang masih perlu diputuskan owner

Urut dari yang paling berdampak:

1. **Ubah health check Coolify dari `/api/health/ready` ke
   `/api/health/live`.** Ini hanya bisa di dashboard Coolify, bukan dari repo.
   Dengan `ready`, masalah database membuat Traefik mencabut seluruh routing,
   sehingga situs mati total. Dengan `live`, Traefik tetap merutekan; halaman
   statis tetap jalan dan halaman yang butuh database menampilkan error. Ini
   bukan obat, tetapi mengubah "mati total" menjadi "sebagian terganggu".
   `ready` tetap dipantau watchdog dan reaper.
2. **Isolasi preview Vercel dari database production (N8).** Pakai project
   Supabase terpisah atau restore target. Cabut `DATABASE_URL` dan
   `SUPABASE_SECRET_KEY` production dari environment preview. Ini juga
   menghilangkan klien tak terduga yang bisa memenuhi pool.
3. **Perbaiki N16.** Upgrade `postgres` dari 3.4.9 ke 4.1.1, atau set
   `fetch_types: false` lalu normalisasi `text[]`. Ini menyentuh dependency dan
   parsing tipe, jadi uji di staging dulu.
4. **Pertimbangkan `DB_POOL_MAX` 8 sampai 10.** Pool 12 menyisakan sedikit
   ruang untuk reaper dan layanan Supabase sendiri. Jangan turun ke 5, angka
   itu sudah terbukti terlalu kecil. Ukur dulu sebelum mengubah.
5. **Isi Telegram di `/root/.atcell-watchdog.env`.** Tanpa token, watchdog
   hanya menulis log dan syslog. Notifikasi ke ponsel tidak terkirim.
6. **Deploy image terverifikasi terbaru.** Image yang berjalan saat insiden
   berasal dari 24 Oktober 2026 (`ac21aead`), sedangkan `Dockerfile.coolify`
   sudah menunjuk `sha-2e6e338`. Deploy membawa perbaikan yang belum jalan.
   Setelah deploy, cek `/api/health/ready` dan header CSP di `/id`.
7. **Pasang uptime monitor eksternal.** Watchdog berjalan di VPS yang sama.
   Kalau VPS mati, watchdog ikut mati dan tidak bisa memberi kabar. Sentry
   uptime sudah ada; UptimeRobot atau layanan serupa menutup celah VPS mati.

### Jangan lakukan

- Jangan restart database atau menjalankan `DROP`, `TRUNCATE`, atau
  `DELETE` tanpa `WHERE`.
- Jangan restart container berulang tanpa membersihkan backend. Itu tidak
  melepas backend di sisi Supavisor.
- Jangan membunuh semua sesi database. Kriteria yang sempit sudah cukup.
- Jangan menaruh password atau `DATABASE_URL` di argumen perintah, shell
  history, atau log. Pakai berkas 0600 seperti contoh di atas.
- Jangan menaikkan `DB_POOL_MAX` untuk "mengatasi" pool penuh. Itu menambah
  tekanan ke pooler, bukan mengurangi.

## Checklist lima menit saat kejadian lagi

1. `curl -s https://atcell.my.id/` menghasilkan `no available server`?
2. Masuk VPS, cek container dengan label
   `coolify.applicationUuid=mebqjoh2ne1y3vt6jqryvvu9`.
3. `docker logs` memuat `ECHECKOUTTIMEOUT`?
4. Konek lewat port 5432, hitung backend `ClientRead` lebih dari 5 menit.
5. Jalankan reaper, atau SQL terminasi manual.
6. Restart container aplikasi.
7. Verifikasi `/api/health/ready`, `/id`, dan etalase.
8. Catat timeline dan tindakan di `docs/STATUS.md` baris N15.

Kalau langkah 4 juga gagal karena mode session penuh, pakai SQL Editor
Supabase. Kalau Supabase sendiri tidak bisa diakses, itu insiden berbeda:
eskalasi ke Supabase support dan jangan menyentuh VPS lebih jauh.

## Referensi

- `scripts/atcell-db-reaper.sh`: skrip reaper.
- `tests/reaper-durability.test.ts`: test fallback dan terminasi.
- `docs/DEPLOYMENT-REDUNDANCY.md`: runbook deployment, bagian
  "Pembersih koneksi pooler (reaper)".
- `docs/STATUS.md`: N15 (insiden pooler), N16 (driver `postgres`), N8 (preview
  Vercel).
