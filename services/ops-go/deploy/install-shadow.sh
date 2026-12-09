#!/usr/bin/env bash
# Pasang pilot Go atcell-ops sebagai unit systemd shadow berdampingan
# dengan cron shell production. Skrip ini TIDAK mematikan cron shell dan
# TIDAK mengaktifkan mode live reaper mana pun.
#
# Pemakaian:
#   install-shadow.sh                      hanya mencetak rencana (dry-run)
#   install-shadow.sh --apply              pasang binary dan unit, timer tetap mati
#   install-shadow.sh --apply --enable-timers-shadow
#                                          pasang dan nyalakan timer shadow
#
# Binary dibaca dari services/ops-go/atcell-ops (hasil make di folder itu)
# atau dari argumen pertama bila diberikan.
set -euo pipefail
umask 077

APPLY=0
ENABLE_TIMERS=0
BIN_ARG=""
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --enable-timers-shadow) ENABLE_TIMERS=1; APPLY=1 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) BIN_ARG="$arg" ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
OPS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BIN_SRC="${BIN_ARG:-$OPS_DIR/atcell-ops}"
UNIT_DIR="/etc/systemd/system"
UNITS=(atcell-watchdog-go.service atcell-watchdog-go.timer atcell-db-reaper-go.service atcell-db-reaper-go.timer)

jalankan() {
  if [ "$APPLY" -eq 1 ]; then
    printf '+ %s\n' "$*"
    "$@"
  else
    printf '[dry-run] %s\n' "$*"
  fi
}

if [ ! -x "$BIN_SRC" ]; then
  echo "Binary tidak ditemukan atau tidak bisa dieksekusi: $BIN_SRC" >&2
  echo "Bangun dulu dengan: (cd $OPS_DIR && make build)" >&2
  exit 1
fi

echo "Rencana pemasangan pilot shadow atcell-ops:"
echo "  binary sumber : $BIN_SRC"
echo "  binary tujuan : /usr/local/bin/atcell-ops"
echo "  state shadow  : /var/lib/atcell-watchdog-go-shadow"
echo "  log shadow    : /var/log/atcell-watchdog-go-shadow.log, /var/log/atcell-db-reaper-go-shadow.log"
echo "  env reaper    : /root/.atcell-ops.env (dibuat sebagai template kosong 0600 bila belum ada; isi DATABASE_URL manual oleh operator)"
echo "  timer shadow  : $([ "$ENABLE_TIMERS" -eq 1 ] && echo DINYALAKAN || echo tetap mati)"
echo "  cron shell    : TIDAK disentuh"
echo

jalankan install -m 0755 "$BIN_SRC" /usr/local/bin/atcell-ops
jalankan install -d -m 0700 /var/lib/atcell-watchdog-go-shadow
jalankan touch /var/log/atcell-watchdog-go-shadow.log /var/log/atcell-db-reaper-go-shadow.log
jalankan chmod 0600 /var/log/atcell-watchdog-go-shadow.log /var/log/atcell-db-reaper-go-shadow.log

if [ ! -f /root/.atcell-ops.env ]; then
  if [ "$APPLY" -eq 1 ]; then
    printf '# Isi DATABASE_URL production untuk reaper Go pilot di sini.\n# Baris ini sengaja dikomentari: tanpa URL, reaper pilot keluar kode 2\n# dan tidak menghitung apa pun. Jangan commit berkas ini ke mana pun.\n# DATABASE_URL=\n' > /root/.atcell-ops.env
    chmod 0600 /root/.atcell-ops.env
    echo "Template /root/.atcell-ops.env dibuat. Isi DATABASE_URL manual, lalu lanjutkan shadow."
  else
    echo "[dry-run] buat template kosong /root/.atcell-ops.env (0600)"
  fi
fi

for unit in "${UNITS[@]}"; do
  jalankan install -m 0644 "$SCRIPT_DIR/$unit" "$UNIT_DIR/$unit"
done
jalankan systemctl daemon-reload

if [ "$ENABLE_TIMERS" -eq 1 ]; then
  jalankan systemctl enable --now atcell-watchdog-go.timer atcell-db-reaper-go.timer
fi

cat <<'CATATAN'

Selesai. Rollback kapan pun:
  systemctl disable --now atcell-watchdog-go.timer atcell-db-reaper-go.timer
  rm /etc/systemd/system/atcell-*-go.*
  systemctl daemon-reload
Cron shell production tidak pernah diubah oleh skrip ini, jadi rollback
cukup mematikan pilot.
CATATAN
