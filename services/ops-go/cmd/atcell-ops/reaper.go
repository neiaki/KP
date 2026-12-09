package main

import (
	"context"
	"flag"
	"fmt"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Porting dari scripts/atcell-db-reaper.sh dengan dua pagar pilot yang
// disengaja:
//  1. Dry-run adalah default. Terminasi hanya jalan bila --live diberikan
//     DAN REAPER_DRY_RUN tidak = 1. Skrip shell membunuh secara default;
//     perubahan default ini inti dari pilot shadow.
//  2. URL aplikasi diambil dari environment (DATABASE_URL /
//     REAPER_DATABASE_URL), bukan dari docker inspect container Coolify
//     seperti shell. Operator pilot menjalankan binary ini dengan env
//     yang terisi; cara pengambilan dari container menyusul hanya bila
//     pilot dipromosikan, dengan paritas yang diuji terpisah.
//
// Sisanya identik: urutan kandidat eksplisit -> sesi (5432) -> utama,
// SQL kandidat yang sama, hitung+terminasi dalam satu koneksi, kode
// keluar 2/3/4 yang sama, dan pesan log yang sama.
type reaperConfig struct {
	logPath    string
	envFile    string
	batasMenit int
	timeoutSec int
	live       bool
}

type reaperCandidate struct {
	label string
	url   string
}

// urlSesi menurunkan URL mode session dari URL aplikasi: hanya port 6543
// (transaction pooling Supavisor) yang diganti 5432, persis seperti sed di
// skrip shell. URL yang tidak ter-parse atau berport lain tidak diubah.
func urlSesi(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Port() != "6543" {
		return raw
	}
	u.Host = strings.Replace(u.Host, ":6543", ":5432", 1)
	return u.String()
}

func kandidatReaper(urlEksplisit, urlAplikasi string) []reaperCandidate {
	var hasil []reaperCandidate
	tambah := func(label, raw string) {
		if raw == "" {
			return
		}
		for _, k := range hasil {
			if k.url == raw {
				return
			}
		}
		hasil = append(hasil, reaperCandidate{label: label, url: raw})
	}
	tambah("eksplisit", urlEksplisit)
	if sesi := urlSesi(urlAplikasi); sesi != urlAplikasi {
		tambah("sesi", sesi)
	}
	tambah("utama", urlAplikasi)
	return hasil
}

// resolveDryRun: REAPER_DRY_RUN=1 selalu menang (kompatibel shell), selain
// itu terminasi hanya bila --live secara eksplisit diberikan.
func resolveDryRun(live bool, envDryRun string) bool {
	if envDryRun == "1" {
		return true
	}
	return !live
}

type reaperDB interface {
	countCandidates(ctx context.Context, batasMenit int) (int, error)
	terminateCandidates(ctx context.Context, batasMenit int) (total int, killed int, err error)
	close()
}

const reaperCountSQL = `
with kandidat as (
  select pid
  from pg_stat_activity
  where backend_type = 'client backend'
    and wait_event = 'ClientRead'
    and xact_start is not null
    and xact_start < now() - make_interval(mins => $1)
    and pid <> pg_backend_pid()
)
select count(*) from kandidat`

const reaperCleanSQL = `
with kandidat as materialized (
  select pid
  from pg_stat_activity
  where backend_type = 'client backend'
    and wait_event = 'ClientRead'
    and xact_start is not null
    and xact_start < now() - make_interval(mins => $1)
    and pid <> pg_backend_pid()
),
dibunuh as (
  select pg_terminate_backend(pid) as berhasil from kandidat
)
select (select count(*) from kandidat), (select count(*) from dibunuh where berhasil)`

type pgxReaper struct{ conn *pgx.Conn }

func (p *pgxReaper) countCandidates(ctx context.Context, batasMenit int) (int, error) {
	var n int
	err := p.conn.QueryRow(ctx, reaperCountSQL, batasMenit).Scan(&n)
	return n, err
}

func (p *pgxReaper) terminateCandidates(ctx context.Context, batasMenit int) (int, int, error) {
	var total, killed int
	err := p.conn.QueryRow(ctx, reaperCleanSQL, batasMenit).Scan(&total, &killed)
	return total, killed, err
}

func (p *pgxReaper) close() { _ = p.conn.Close(context.Background()) }

// sambungkanReaper membuka satu koneksi pgx murni. QueryExecModeExec
// (simple protocol) dipakai karena dokumentasi pgx memperingatkan prepared
// statement bermasalah di transaction pooling: koneksi bisa berganti antar
// checkout. Reaper hanya menjalankan satu query per koneksi, jadi mode ini
// bukan kompromi apa pun untuknya.
func sambungkanReaper(ctx context.Context, rawURL string) (reaperDB, error) {
	cfg, err := pgx.ParseConfig(rawURL)
	if err != nil {
		return nil, err
	}
	cfg.DefaultQueryExecMode = pgx.QueryExecModeExec
	conn, err := pgx.ConnectConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	return &pgxReaper{conn: conn}, nil
}

// redaksiURL membuang kemunculan persis URL koneksi dari teks error sebelum
// masuk log. URL memuat kata sandi database.
func redaksiURL(teks string, kandidat []reaperCandidate) string {
	for _, k := range kandidat {
		teks = strings.ReplaceAll(teks, k.url, "[url]")
	}
	return teks
}

func runReaperCore(cfg reaperConfig, log *lineLogger, kandidat []reaperCandidate, dryRun bool,
	notify func(text string), sambungkan func(ctx context.Context, rawURL string) (reaperDB, error)) int {
	if len(kandidat) == 0 {
		log.catat("error", "DATABASE_URL tidak ditemukan di environment. Jalankan dengan DATABASE_URL atau REAPER_DATABASE_URL terisi.")
		return 2
	}
	var galatTerakhir string
	for _, k := range kandidat {
		ctx, batal := context.WithTimeout(context.Background(), time.Duration(cfg.timeoutSec)*time.Second)
		db, err := sambungkan(ctx, k.url)
		if err != nil {
			galatTerakhir = err.Error()
			batal()
			continue
		}
		if dryRun {
			n, errCount := db.countCandidates(ctx, cfg.batasMenit)
			db.close()
			batal()
			if errCount != nil {
				galatTerakhir = errCount.Error()
				continue
			}
			if n == 0 {
				return 0
			}
			log.catat("warning", fmt.Sprintf("Menemukan %d backend ClientRead lebih tua dari %d menit (koneksi mode %s).", n, cfg.batasMenit, k.label))
			log.catat("info", "DRY RUN aktif: tidak ada backend yang dibunuh.")
			return 0
		}
		total, killed, errClean := db.terminateCandidates(ctx, cfg.batasMenit)
		db.close()
		batal()
		if errClean != nil {
			galatTerakhir = errClean.Error()
			continue
		}
		if total == 0 {
			return 0
		}
		log.catat("alert", fmt.Sprintf("Reaper membunuh %d dari %d backend pooler yang menunggu client (batas %d menit, koneksi mode %s).", killed, total, cfg.batasMenit, k.label))
		notify(fmt.Sprintf("At Cell: reaper membunuh %d dari %d koneksi pooler macet (ClientRead > %d menit).", killed, total, cfg.batasMenit))
		return 0
	}
	galatTerakhir = redaksiURL(galatTerakhir, kandidat)
	if dryRun {
		log.catat("error", "Gagal menghitung kandidat lewat semua mode koneksi: "+galatTerakhir)
		return 3
	}
	log.catat("error", "Gagal terminasi lewat semua mode koneksi: "+galatTerakhir)
	return 4
}

func runReaperCmd(args []string) int {
	cfg := reaperConfig{
		logPath:    envAtau("REAPER_LOG", "/var/log/atcell-db-reaper.log"),
		envFile:    envAtau("WATCHDOG_ENV_FILE", "/root/.atcell-watchdog.env"),
		batasMenit: envInt("REAPER_MAX_AGE_MIN", 5),
		timeoutSec: 15,
	}
	fs := flag.NewFlagSet("reaper", flag.ContinueOnError)
	fs.StringVar(&cfg.logPath, "log", cfg.logPath, "berkas log")
	fs.StringVar(&cfg.envFile, "env-file", cfg.envFile, "berkas env Telegram")
	fs.IntVar(&cfg.batasMenit, "batas-menit", cfg.batasMenit, "umur minimum transaksi ClientRead dalam menit")
	fs.IntVar(&cfg.timeoutSec, "timeout", cfg.timeoutSec, "timeout satu percobaan koneksi dalam detik")
	fs.BoolVar(&cfg.live, "live", false, "izinkan terminasi nyata (tanpa flag ini selalu dry-run)")
	urlEksplisit := fs.String("database-url", os.Getenv("REAPER_DATABASE_URL"), "URL koneksi eksplisit (mengalahkan turunan sesi/utama)")
	urlAplikasi := fs.String("app-database-url", os.Getenv("DATABASE_URL"), "URL aplikasi asal kandidat sesi dan utama")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	log := &lineLogger{logPath: cfg.logPath, tag: "atcell-db-reaper", syslog: true}
	hint := "Notifikasi Telegram gagal terkirim. Periksa token di " + cfg.envFile + "."
	notify := func(text string) {
		notifyTelegram(context.Background(), log, cfg.envFile, hint, text)
	}
	kandidat := kandidatReaper(*urlEksplisit, *urlAplikasi)
	return runReaperCore(cfg, log, kandidat, resolveDryRun(cfg.live, os.Getenv("REAPER_DRY_RUN")), notify, sambungkanReaper)
}
