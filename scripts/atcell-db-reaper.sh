#!/usr/bin/env bash
# Pembersih koneksi pooler Supavisor yang ditinggal klientnya.
#
# Kenapa ini ada: pada 16 Nov 2026 situs atcell.my.id 503 selama seharian lebih
# karena 16 koneksi di sisi Supavisor macet di wait_event ClientRead (query
# selesai, jawaban sudah terkirim, tapi client tidak pernah membaca/menutup).
# Pool transaction mode penuh, /api/health/ready menjawab 503, dan Traefik
# menghentikan seluruh routing. pg_terminate_backend adalah jalan keluar yang
# dipakai, dan itu harus dijadwalkan.
#
# Cara kerja: mencari backend client yang menunggu ClientRead dengan transaksi
# terbuka lebih tua dari REAPER_MAX_AGE_MIN (bawaan 5 menit), lalu dibunuh.
# Query publik snapshot butuh milidetik dan transaksi aplikasi tidak pernah
# menunggu input pengguna, jadi tidak ada transaksi sah yang menganggur lima
# menit menunggu client. Ambang lama 30 menit terlalu lambat: pada 2 Des 2026
# pool penuh hanya 17 menit setelah koneksi macet baru muncul, sebelum reaper
# sempat menganggapnya kandidat.
#
# Kenapa mode session dicoba lebih dulu: pada 2 Des 2026 reaper yang sudah
# terjadwal tidak bisa bekerja karena memakai DATABASE_URL port 6543, dan port
# itu justru penuh oleh koneksi yang mau dibersihkan. Supavisor memisahkan pool
# transaction (6543) dari session (5432), jadi reaper masuk lewat 5432 yang
# tidak dipakai aplikasi. Kalau host bukan pooler Supabase, URL turunan sama
# dengan aslinya dan tidak ada percobaan tambahan.
#
# Keamanan: hanya membunuh backend client yang menunggu ClientRead dengan
# transaksi terbuka lebih tua dari batas. Backend yang sedang benar-benar
# menjalankan statement tidak terpilih. REAPER_DRY_RUN=1 hanya melaporkan
# kandidat tanpa membunuh apa pun.
#
# DATABASE_URL dibaca dari environment, atau diambil dari container aplikasi
# yang berlabel coolify.applicationUuid=$APP_UUID. Secret hanya ditulis ke
# berkas sementara 0600 dan tidak pernah tercetak ke log maupun argv; berkas
# itu dihapus oleh trap di akhir.
set -uo pipefail
umask 077

LOG="${REAPER_LOG:-/var/log/atcell-db-reaper.log}"
ENV_FILE="${WATCHDOG_ENV_FILE:-/root/.atcell-watchdog.env}"
APP_UUID="${APP_UUID:-mebqjoh2ne1y3vt6jqryvvu9}"
BATAS_MENIT="${REAPER_MAX_AGE_MIN:-5}"
case "$BATAS_MENIT" in
  ''|*[!0-9]*)
    echo "REAPER_MAX_AGE_MIN harus bilangan bulat positif." >&2
    exit 2
    ;;
esac
# Nol (termasuk "00" dan seterusnya) ditolak eksplisit: batas 0 berarti
# setiap transaksi ClientRead langsung jadi kandidat bunuh, termasuk
# koneksi sah yang baru saja terbuka. Pola *[!0]* membedakan nol dari
# angka lain tanpa jebakan oktal pada nilai berawalan nol.
case "$BATAS_MENIT" in
  *[!0]*)
    ;;
  *)
    echo "REAPER_MAX_AGE_MIN=0 tidak diizinkan; harus bilangan bulat positif." >&2
    exit 2
    ;;
esac

# Satu run dalam satu waktu: dua run cron yang tumpang tindih bisa
# menghitung kandidat yang sama lalu sama-sama membunuh/mencatat dua kali.
# fd 9 memegang lockfile selama proses hidup; flock -n berarti run yang
# kalah langsung keluar bersih (0) tanpa mengganggu run yang menang.
# Pola file lock standar repo tidak ada, jadi /tmp/atcell-db-reaper.lock.
REAPER_LOCK_FILE="${REAPER_LOCK_FILE:-/tmp/atcell-db-reaper.lock}"
if command -v flock >/dev/null 2>&1; then
  exec 9>"$REAPER_LOCK_FILE" || exit 0
  flock -n 9 || exit 0
fi
PSQL_IMAGE="${PSQL_IMAGE:-postgres:17-alpine}"

catat() {
  # Tingkat dipakai langsung sebagai level syslog, sama seperti watchdog.
  printf '%s %s %s\n' "$(date -u +%Y%m%dT%H%M%SZ)" "$1" "$2" >>"$LOG"
  if command -v logger >/dev/null 2>&1; then
    logger -t atcell-db-reaper -p "daemon.$1" -- "$2" 2>/dev/null || true
  fi
}

notify() {
  # Berkas env yang sama dengan watchdog: satu token Telegram, dua pemakai.
  [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ] || return 0
  if ! printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' \
    "$TELEGRAM_BOT_TOKEN" \
    | curl -sS --fail -m 15 -o /dev/null --config - \
      --data-urlencode "chat_id=$TELEGRAM_CHAT_ID" \
      --data-urlencode "text=$1" 2>/dev/null; then
    catat warning "Notifikasi Telegram gagal terkirim. Periksa token di $ENV_FILE."
  fi
}

[ -f "$ENV_FILE" ] && { set -a; . "$ENV_FILE"; set +a; }

TMPDIR_REAPER=""
bersihkan() {
  [ -n "$TMPDIR_REAPER" ] && rm -rf -- "$TMPDIR_REAPER"
}
trap bersihkan EXIT

TMPDIR_REAPER="$(mktemp -d)"
chmod 700 "$TMPDIR_REAPER"

# URL aplikasi tetap dibutuhkan sebagai kandidat terakhir, bahkan ketika
# REAPER_DATABASE_URL diisi. Kalau DATABASE_URL tidak ada di environment,
# nilainya diambil dari container yang sedang melayani.
url_aplikasi="${DATABASE_URL:-}"
if [ -z "$url_aplikasi" ]; then
  cid="$(docker ps --filter "label=coolify.applicationUuid=${APP_UUID}" --format '{{.Names}}' | head -n1)"
  if [ -z "$cid" ]; then
    catat error "Container aplikasi dengan label coolify.applicationUuid=${APP_UUID} tidak ditemukan."
    exit 2
  fi
  # Hanya DATABASE_URL yang diambil, langsung ke variabel. Seluruh env
  # container tidak lagi ditulis ke disk.
  url_aplikasi="$(docker exec "$cid" printenv DATABASE_URL 2>/dev/null || true)"
  if [ -z "$url_aplikasi" ]; then
    catat error "DATABASE_URL tidak ditemukan di container $cid."
    exit 2
  fi
fi

KANDIDAT_LABEL=()
KANDIDAT_URL=()
KANDIDAT_ENV=()

tambah_kandidat() {
  local label="$1" url="$2" i idx
  [ -n "$url" ] || return 0
  for i in "${!KANDIDAT_URL[@]}"; do
    [ "${KANDIDAT_URL[$i]}" = "$url" ] && return 0
  done
  idx="${#KANDIDAT_URL[@]}"
  printf 'DATABASE_URL=%s\n' "$url" >"$TMPDIR_REAPER/env-$idx"
  chmod 600 "$TMPDIR_REAPER/env-$idx"
  KANDIDAT_URL+=("$url")
  KANDIDAT_LABEL+=("$label")
  KANDIDAT_ENV+=("$TMPDIR_REAPER/env-$idx")
}

# Koneksi eksplisit menang, berguna kalau operator punya URL direct
# (db.<ref>.supabase.co:5432) yang tidak lewat Supavisor sama sekali.
tambah_kandidat "eksplisit" "${REAPER_DATABASE_URL:-}"

# Pooler Supabase memakai 6543 untuk transaction mode dan 5432 untuk session
# mode. Hanya port 6543 yang diganti, supaya URL direct yang sudah 5432 tidak
# diubah.
url_sesi="$(printf '%s' "$url_aplikasi" | sed -E 's#(:6543)([/?]|$)#:5432\2#')"
if [ "$url_sesi" != "$url_aplikasi" ]; then
  tambah_kandidat "sesi" "$url_sesi"
fi
tambah_kandidat "utama" "$url_aplikasi"

psql_jalan() {
  # SQL dibaca dari stdin supaya tanda kutip di dalamnya tidak pernah menyentuh
  # quoting shell maupun argv container.
  local envfile="$1"
  docker run --rm -i \
    --env-file "$envfile" \
    -e "PSQL_BATAS=$BATAS_MENIT" \
    "$PSQL_IMAGE" sh -c \
    'psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v batas="$PSQL_BATAS" -tAf -'
}

# Jalankan satu berkas SQL lewat kandidat koneksi berurutan. Mode yang berhasil
# ditulis ke berkas terpisah karena fungsi ini dipanggil di dalam command
# substitution (subshell), jadi variabel biasa tidak terbawa keluar.
jalankan_sql() {
  local sqlfile="$1" envfile keluaran="" i galat=""
  for i in "${!KANDIDAT_ENV[@]}"; do
    envfile="${KANDIDAT_ENV[$i]}"
    if keluaran="$(psql_jalan "$envfile" <"$sqlfile" 2>&1)"; then
      printf '%s\n' "${KANDIDAT_LABEL[$i]}" >"$TMPDIR_REAPER/mode"
      printf '%s' "$keluaran"
      return 0
    fi
    galat="$(printf '%s' "$keluaran" | tail -n1)"
  done
  printf 'GAGAL: %s' "$galat"
  return 1
}

cat >"$TMPDIR_REAPER/hitung.sql" <<'SQL'
with kandidat as (
  select pid
  from pg_stat_activity
  where backend_type = 'client backend'
    and wait_event = 'ClientRead'
    and xact_start is not null
    and xact_start < now() - make_interval(mins => :batas)
    and pid <> pg_backend_pid()
)
select count(*) from kandidat;
SQL

if [ "${REAPER_DRY_RUN:-0}" = "1" ]; then
  kandidat="$(jalankan_sql "$TMPDIR_REAPER/hitung.sql")" || {
    catat error "Gagal menghitung kandidat lewat semua mode koneksi: $kandidat"
    exit 3
  }
  kandidat="$(printf '%s' "$kandidat" | tail -n1 | tr -d '[:space:]')"
  if ! [[ "$kandidat" =~ ^[0-9]+$ ]]; then
    catat error "Output tidak terduga dari psql: $kandidat"
    exit 3
  fi
  if [ "$kandidat" -eq 0 ]; then
    exit 0
  fi
  MODE_TERPAKAI="$(cat "$TMPDIR_REAPER/mode" 2>/dev/null || true)"
  catat warning "Menemukan $kandidat backend ClientRead lebih tua dari ${BATAS_MENIT} menit (koneksi mode ${MODE_TERPAKAI:-tidak diketahui})."
  catat info "DRY RUN aktif: tidak ada backend yang dibunuh."
  exit 0
fi

# Hitung dan terminasi dalam SATU koneksi. Versi lama memakai dua docker run
# terpisah: koneksi pertama menghitung, koneksi kedua membunuh. Saat pool
# hampir penuh, koneksi kedua bisa gagal checkout tepat setelah yang pertama
# selesai, dan reaper melaporkan "Gagal menghitung kandidat" tanpa membunuh
# apa pun. Materialized memastikan daftar pid yang dihitung dan dibunuh sama.
cat >"$TMPDIR_REAPER/bersihkan.sql" <<'SQL'
with kandidat as materialized (
  select pid
  from pg_stat_activity
  where backend_type = 'client backend'
    and wait_event = 'ClientRead'
    and xact_start is not null
    and xact_start < now() - make_interval(mins => :batas)
    and pid <> pg_backend_pid()
),
dibunuh as (
  select pg_terminate_backend(pid) as berhasil from kandidat
)
select (select count(*) from kandidat) || '|' || (select count(*) from dibunuh where berhasil);
SQL

hasil="$(jalankan_sql "$TMPDIR_REAPER/bersihkan.sql")" || {
  catat error "Gagal terminasi lewat semua mode koneksi: $hasil"
  exit 4
}

hasil="$(printf '%s' "$hasil" | tail -n1 | tr -d '[:space:]')"
total="${hasil%%|*}"
dibunuh="${hasil##*|}"
if ! [[ "$total" =~ ^[0-9]+$ && "$dibunuh" =~ ^[0-9]+$ ]]; then
  catat error "Output tidak terduga dari psql: $hasil"
  exit 3
fi

if [ "$total" -eq 0 ]; then
  exit 0
fi

MODE_TERPAKAI="$(cat "$TMPDIR_REAPER/mode" 2>/dev/null || true)"
catat alert "Reaper membunuh $dibunuh dari $total backend pooler yang menunggu client (batas ${BATAS_MENIT} menit, koneksi mode ${MODE_TERPAKAI:-tidak diketahui})."
notify "At Cell: reaper membunuh $dibunuh dari $total koneksi pooler macet (ClientRead > ${BATAS_MENIT} menit)."
exit 0
