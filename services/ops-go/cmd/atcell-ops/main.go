// atcell-ops: pilot Go untuk pekerjaan operasional VPS At Cell.
//
// Binary ini adalah pilot shadow dari dua skrip shell production:
//
//   - scripts/atcell-watchdog.sh   -> subcommand "watchdog"
//   - scripts/atcell-db-reaper.sh  -> subcommand "reaper"
//
// Skrip shell tetap kanonis. Pilot ini tidak menggantikan cron mana pun
// sampai paritas keluarannya terbukti (lihat README.md di folder ini).
// Subcommand sama-sama one-shot yang dipanggil cron/systemd-timer seperti
// shell sekarang, bukan daemon: interval watchdog/reaper adalah 5 menit,
// jadi penghematan spawn proses daemon tidak terukur dibanding biaya
// supervisi dan state di memori yang hilang saat restart.
package main

import (
	"fmt"
	"os"
	"runtime"
)

// Diisi saat build produksi pilot lewat
// -ldflags "-X main.version=<sha>" supaya log dan laporan pilot selalu
// bisa ditautkan ke commit pembuat binarinya.
var version = "dev (pilot shadow)"

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(args []string) int {
	if len(args) == 0 {
		usage()
		return 2
	}
	switch args[0] {
	case "watchdog":
		return runWatchdogCmd(args[1:])
	case "reaper":
		return runReaperCmd(args[1:])
	case "smoke":
		return runSmokeCmd(args[1:])
	case "restore-storage":
		return runRestoreStorageCmd(args[1:])
	case "version", "--version":
		fmt.Printf("atcell-ops %s (%s, %s/%s)\n", version, runtime.Version(), runtime.GOOS, runtime.GOARCH)
		return 0
	case "-h", "--help", "help":
		usage()
		return 0
	default:
		fmt.Fprintf(os.Stderr, "subcommand tidak dikenal: %s\n", args[0])
		usage()
		return 2
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "Pemakaian: atcell-ops <subcommand> [flags]")
	fmt.Fprintln(os.Stderr, "  watchdog   Periksa /api/health/ready lewat jalur production (pilot shadow)")
	fmt.Fprintln(os.Stderr, "  reaper     Laporkan/terminasi backend pooler ClientRead macet (dry-run default)")
	fmt.Fprintln(os.Stderr, "  smoke      deployment|render|perf: porting skrip mjs smoke/perf (pilot shadow)")
	fmt.Fprintln(os.Stderr, "  restore-storage  Verifikasi arsip Storage saja; mode apply ditolak pilot")
	fmt.Fprintln(os.Stderr, "  version    Cetak versi binary")
}
