package main

import (
	"context"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Porting dari scripts/atcell-watchdog.sh dengan semantik yang sama persis:
// state machine ambang 2x gagal, berkas state/fails/incident/beat dengan
// format yang sama, pencatatan hanya saat berubah plus pengulangan tiap
// ULANG_MENIT selama outage. Perbedaan yang disengaja hanya tiga, dan
// semuanya soal pilot: probe dan jam bisa disuntik saat test, dan pemanggil
// wajib memilih direktori state secara sadar lewat flag/env (README.md).
type watchdogConfig struct {
	logPath    string
	stateDir   string
	envFile    string
	url        string
	host       string
	resolve    string
	timeoutSec int
	batasGagal int
	ulangMenit int
}

func watchdogConfigDariEnv() watchdogConfig {
	host := envAtau("WATCHDOG_HOST", "atcell.my.id")
	resolve, resolveDiset := os.LookupEnv("WATCHDOG_RESOLVE")
	if !resolveDiset {
		resolve = host + ":443:127.0.0.1"
	}
	return watchdogConfig{
		logPath:    envAtau("WATCHDOG_LOG", "/var/log/atcell-watchdog.log"),
		stateDir:   envAtau("WATCHDOG_STATE_DIR", "/var/lib/atcell-watchdog"),
		envFile:    envAtau("WATCHDOG_ENV_FILE", "/root/.atcell-watchdog.env"),
		url:        envAtau("WATCHDOG_URL", "https://atcell.my.id/api/health/ready"),
		host:       host,
		resolve:    resolve,
		timeoutSec: envInt("WATCHDOG_TIMEOUT", 15),
		batasGagal: envInt("WATCHDOG_BATAS_GAGAL", 2),
		ulangMenit: envInt("WATCHDOG_ULANG_MENIT", 30),
	}
}

func envAtau(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}

func runWatchdogCmd(args []string) int {
	cfg := watchdogConfigDariEnv()
	fs := flag.NewFlagSet("watchdog", flag.ContinueOnError)
	fs.StringVar(&cfg.logPath, "log", cfg.logPath, "berkas log")
	fs.StringVar(&cfg.stateDir, "state-dir", cfg.stateDir, "direktori state (untuk shadow, pakai direktori terpisah dari shell)")
	fs.StringVar(&cfg.envFile, "env-file", cfg.envFile, "berkas env Telegram")
	fs.StringVar(&cfg.url, "url", cfg.url, "URL health check internal")
	fs.StringVar(&cfg.host, "host", cfg.host, "host SNI/Host")
	fs.StringVar(&cfg.resolve, "resolve", cfg.resolve, "pemetaan host:port:ip seperti curl --resolve; kosong = tanpa pemetaan")
	fs.IntVar(&cfg.timeoutSec, "timeout", cfg.timeoutSec, "timeout probe dalam detik")
	fs.IntVar(&cfg.batasGagal, "batas-gagal", cfg.batasGagal, "kali gagal berturut-turut sebelum status fail")
	fs.IntVar(&cfg.ulangMenit, "ulang-menit", cfg.ulangMenit, "jeda menit antar pencatatan selama outage")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	log := &lineLogger{logPath: cfg.logPath, tag: "atcell-watchdog", syslog: true}
	hint := "Notifikasi Telegram gagal terkirim. Periksa TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID di " + cfg.envFile + "."
	notify := func(text string) {
		notifyTelegram(context.Background(), log, cfg.envFile, hint, text)
	}
	return runWatchdog(cfg, log, func() string { return probeHealthCode(cfg) }, func() time.Time { return time.Now().UTC() }, notify)
}

// probeHealthCode meniru curl di skrip shell: kode HTTP sebagai string,
// "000" untuk kegagalan transport apa pun. Pemetaan --resolve dilakukan di
// dialer: nama host dari URL dijawab dengan IP lokal, sedangkan SNI dan
// verifikasi sertifikat tetap ditujukan ke hostname URL seperti curl.
func probeHealthCode(cfg watchdogConfig) string {
	resolveHost, resolveIP := "", ""
	if cfg.resolve != "" {
		bagian := strings.Split(cfg.resolve, ":")
		if len(bagian) == 3 {
			resolveHost, resolveIP = bagian[0], bagian[2]
		}
	}
	dialer := &net.Dialer{Timeout: time.Duration(cfg.timeoutSec) * time.Second}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err == nil && resolveHost != "" && host == resolveHost {
				addr = net.JoinHostPort(resolveIP, port)
			}
			return dialer.DialContext(ctx, network, addr)
		},
	}
	client := &http.Client{Timeout: time.Duration(cfg.timeoutSec) * time.Second, Transport: transport}
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, cfg.url, nil)
	if err != nil {
		return "000"
	}
	resp, err := client.Do(req)
	if err != nil {
		return "000"
	}
	defer resp.Body.Close()
	return strconv.Itoa(resp.StatusCode)
}

func bacaState(stateDir, nama string) string {
	b, err := os.ReadFile(filepath.Join(stateDir, nama))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func tulisState(stateDir, nama, isi string) {
	_ = os.WriteFile(filepath.Join(stateDir, nama), []byte(isi+"\n"), 0o600)
}

// lamaMenit menghitung durasi insiden dari epoch di berkas incident.
// Mengembalikan string kosong bila berkas tidak terbaca, persis seperti
// fungsi lama_menit() di shell yang diam dalam kasus itu.
func lamaMenit(stateDir string, now time.Time) string {
	isi := bacaState(stateDir, "incident")
	for _, baris := range strings.Split(isi, "\n") {
		if strings.HasPrefix(baris, "mulai=") {
			mulai, err := strconv.ParseInt(strings.TrimSpace(strings.TrimPrefix(baris, "mulai=")), 10, 64)
			if err != nil || mulai == 0 {
				return ""
			}
			return strconv.FormatInt((now.Unix()-mulai)/60, 10)
		}
	}
	return ""
}

func runWatchdog(cfg watchdogConfig, log *lineLogger, probe func() string, now func() time.Time, notify func(text string)) int {
	if err := os.MkdirAll(cfg.stateDir, 0o700); err != nil {
		log.catat("error", fmt.Sprintf("Direktori state %s tidak bisa dibuat: %v", cfg.stateDir, err))
		return 2
	}
	kode := probe()
	sebelum := bacaState(cfg.stateDir, "state")
	if sebelum == "" {
		sebelum = "unknown"
	}

	if kode == "200" {
		tulisState(cfg.stateDir, "fails", "0")
		durasi := lamaMenit(cfg.stateDir, now())
		_ = os.Remove(filepath.Join(cfg.stateDir, "incident"))
		_ = os.Remove(filepath.Join(cfg.stateDir, "beat"))
		if sebelum == "unknown" {
			tulisState(cfg.stateDir, "state", "ok")
			log.catat("info", "SEHAT: /api/health/ready 200. Tidak ada catatan sebelumnya, ini run pertama.")
			return 0
		}
		if sebelum != "ok" {
			tulisState(cfg.stateDir, "state", "ok")
			log.catat("info", fmt.Sprintf("PULIH: /api/health/ready kembali 200 setelah %s menit sakit.", durasi))
			notify("At Cell pulih: health check kembali 200.")
		}
		return 0
	}

	gagal := 0
	if n, err := strconv.Atoi(bacaState(cfg.stateDir, "fails")); err == nil {
		gagal = n
	}
	gagal++
	tulisState(cfg.stateDir, "fails", strconv.Itoa(gagal))

	if gagal < cfg.batasGagal {
		log.catat("warning", fmt.Sprintf("peringatan: /api/health/ready menjawab %s (%d/%d)", kode, gagal, cfg.batasGagal))
		return 1
	}

	waktu := now()
	if sebelum != "fail" {
		tulisState(cfg.stateDir, "state", "fail")
		tulisState(cfg.stateDir, "beat", strconv.FormatInt(waktu.Unix(), 10))
		isiIncident := fmt.Sprintf("mulai=%d\nkode=%s\ngagal_beruntun=%d\nurl=%s\ndimulai_pada=%s\n",
			waktu.Unix(), kode, gagal, cfg.url, waktu.Format("2006-01-02T15:04:05Z"))
		_ = os.WriteFile(filepath.Join(cfg.stateDir, "incident"), []byte(isiIncident), 0o600)
		log.catat("alert", fmt.Sprintf("SAKIT: /api/health/ready menjawab %s sebanyak %d kali berturut-turut.", kode, gagal))
		notify(fmt.Sprintf("At Cell sakit: /api/health/ready menjawab %s (%d x berturut-turut).", kode, gagal))
		return 1
	}

	beatLama, _ := strconv.ParseInt(bacaState(cfg.stateDir, "beat"), 10, 64)
	if waktu.Unix()-beatLama >= int64(cfg.ulangMenit*60) {
		tulisState(cfg.stateDir, "beat", strconv.FormatInt(waktu.Unix(), 10))
		durasi := lamaMenit(cfg.stateDir, waktu)
		log.catat("alert", fmt.Sprintf("SAKIT (masih): /api/health/ready menjawab %s, %d kali berturut-turut, sudah %s menit sejak gagal pertama.", kode, gagal, durasi))
		notify(fmt.Sprintf("At Cell masih sakit: /api/health/ready %s sudah %s menit.", kode, durasi))
	}
	return 1
}
