package main

import (
	"bytes"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

type harnessWatchdog struct {
	t      *testing.T
	cfg    watchdogConfig
	logBuf *bytes.Buffer
	now    time.Time
	kode   string
	notify []string
}

func buatHarness(t *testing.T) *harnessWatchdog {
	t.Helper()
	dir := t.TempDir()
	return &harnessWatchdog{
		t:      t,
		cfg:    watchdogConfig{stateDir: dir, url: "https://atcell.my.id/api/health/ready", batasGagal: 2, ulangMenit: 30},
		logBuf: &bytes.Buffer{},
		now:    time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC),
		kode:   "200",
	}
}

func (h *harnessWatchdog) jalankan() int {
	h.t.Helper()
	log := &lineLogger{sink: h.logBuf, tag: "atcell-watchdog"}
	return runWatchdog(h.cfg, log,
		func() string { return h.kode },
		func() time.Time { return h.now },
		func(teks string) { h.notify = append(h.notify, teks) })
}

func (h *harnessWatchdog) tulis(nama, isi string) {
	h.t.Helper()
	if err := os.WriteFile(filepath.Join(h.cfg.stateDir, nama), []byte(isi), 0o600); err != nil {
		t := h.t
		t.Fatal(err)
	}
}

func (h *harnessWatchdog) baca(nama string) string {
	h.t.Helper()
	b, err := os.ReadFile(filepath.Join(h.cfg.stateDir, nama))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func TestProbeHealthCodePemetaanResolve(t *testing.T) {
	// Server uji mendengarkan di 127.0.0.1 port acak. URL memakai nama host
	// palsu dengan port yang sama; tanpa pemetaan resolve dialer akan gagal
	// DNS, dengan pemetaan ia sampai ke server uji. Ini membuktikan jalur
	// yang sama dengan curl --resolve di skrip shell.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer srv.Close()
	parsed, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	cfg := watchdogConfig{
		url:        fmt.Sprintf("http://example.test:%s/api/health/ready", parsed.Port()),
		resolve:    fmt.Sprintf("example.test:%s:127.0.0.1", parsed.Port()),
		timeoutSec: 5,
	}
	if got := probeHealthCode(cfg); got != "503" {
		t.Fatalf("probe dengan resolve = %q, mau 503", got)
	}
	cfg.resolve = ""
	if got := probeHealthCode(cfg); got != "000" {
		t.Fatalf("probe tanpa resolve ke host palsu = %q, mau 000", got)
	}
}

func TestWatchdogSehatRunPertama(t *testing.T) {
	h := buatHarness(t)
	if kodeKeluar := h.jalankan(); kodeKeluar != 0 {
		t.Fatalf("exit = %d, mau 0", kodeKeluar)
	}
	if got := h.baca("state"); got != "ok" {
		t.Fatalf("state = %q, mau ok", got)
	}
	if got := h.baca("fails"); got != "0" {
		t.Fatalf("fails = %q, mau 0", got)
	}
	if !strings.Contains(h.logBuf.String(), "run pertama") {
		t.Fatalf("log run pertama hilang: %s", h.logBuf.String())
	}
	if len(h.notify) != 0 {
		t.Fatalf("run pertama tidak boleh notify, dapat %v", h.notify)
	}
}

func TestWatchdogPeringatanDiBawahAmbang(t *testing.T) {
	h := buatHarness(t)
	h.kode = "503"
	if kodeKeluar := h.jalankan(); kodeKeluar != 1 {
		t.Fatalf("exit = %d, mau 1", kodeKeluar)
	}
	if got := h.baca("fails"); got != "1" {
		t.Fatalf("fails = %q, mau 1", got)
	}
	// State terkonfirmasi tidak ditulis sebelum ambang, sama seperti shell:
	// menulis fail sejak peringatan pertama menghapus transisi ok ke sakit.
	if _, err := os.Stat(filepath.Join(h.cfg.stateDir, "state")); !os.IsNotExist(err) {
		t.Fatalf("berkas state tidak boleh ada sebelum ambang")
	}
	if !strings.Contains(h.logBuf.String(), "peringatan") {
		t.Fatalf("log peringatan hilang: %s", h.logBuf.String())
	}
}

func TestWatchdogTransisiKeFail(t *testing.T) {
	h := buatHarness(t)
	h.tulis("fails", "1\n")
	h.kode = "503"
	if kodeKeluar := h.jalankan(); kodeKeluar != 1 {
		t.Fatalf("exit = %d, mau 1", kodeKeluar)
	}
	if got := h.baca("state"); got != "fail" {
		t.Fatalf("state = %q, mau fail", got)
	}
	incident := h.baca("incident")
	for _, kunci := range []string{"mulai=" + strconv.FormatInt(h.now.Unix(), 10), "kode=503", "gagal_beruntun=2", "url=https://atcell.my.id/api/health/ready"} {
		if !strings.Contains(incident, kunci) {
			t.Fatalf("incident tidak memuat %q:\n%s", kunci, incident)
		}
	}
	if got := h.baca("beat"); got != strconv.FormatInt(h.now.Unix(), 10) {
		t.Fatalf("beat = %q", got)
	}
	if len(h.notify) != 1 || !strings.Contains(h.notify[0], "At Cell sakit") {
		t.Fatalf("notify transisi = %v", h.notify)
	}
}

func TestWatchdogMasihSakitMengulangSetelah30Menit(t *testing.T) {
	h := buatHarness(t)
	mulai := h.now.Add(-90 * time.Minute)
	h.tulis("state", "fail\n")
	h.tulis("fails", "19\n")
	h.tulis("beat", strconv.FormatInt(h.now.Add(-31*time.Minute).Unix(), 10)+"\n")
	h.tulis("incident", "mulai="+strconv.FormatInt(mulai.Unix(), 10)+"\nkode=503\n")
	h.kode = "503"

	if kodeKeluar := h.jalankan(); kodeKeluar != 1 {
		t.Fatalf("exit = %d, mau 1", kodeKeluar)
	}
	if !strings.Contains(h.logBuf.String(), "SAKIT (masih)") || !strings.Contains(h.logBuf.String(), "90 menit") {
		t.Fatalf("log ulang hilang atau durasi salah: %s", h.logBuf.String())
	}
	// Run berikutnya tepat setelahnya tidak boleh mengulang lagi.
	lonjakan := h.logBuf.Len()
	_ = h.jalankan()
	if h.logBuf.Len() != lonjakan {
		t.Fatalf("pengulangan dalam jendela 30 menit harus diam:\n%s", h.logBuf.String())
	}
}

func TestWatchdogPulihMembacaDurasiSebelumIncidentDihapus(t *testing.T) {
	h := buatHarness(t)
	mulai := h.now.Add(-90 * time.Minute)
	h.tulis("state", "fail\n")
	h.tulis("fails", "5\n")
	h.tulis("beat", strconv.FormatInt(h.now.Unix(), 10)+"\n")
	h.tulis("incident", "mulai="+strconv.FormatInt(mulai.Unix(), 10)+"\nkode=503\n")

	if kodeKeluar := h.jalankan(); kodeKeluar != 0 {
		t.Fatalf("exit = %d, mau 0", kodeKeluar)
	}
	if !strings.Contains(h.logBuf.String(), "PULIH: /api/health/ready kembali 200 setelah 90 menit sakit.") {
		t.Fatalf("log pulih salah: %s", h.logBuf.String())
	}
	if _, err := os.Stat(filepath.Join(h.cfg.stateDir, "incident")); !os.IsNotExist(err) {
		t.Fatal("berkas incident harus terhapus saat pulih")
	}
	if len(h.notify) != 1 {
		t.Fatalf("pulih harus notify sekali, dapat %v", h.notify)
	}
}
