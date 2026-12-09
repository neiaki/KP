package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"
)

// Porting dari scripts/smoke-deployment.mjs, smoke-render.mjs, dan
// perf-lighthouse.mjs. Aturan PASS/FAIL, daftar halaman, konten kunci,
// dan format baris output dipertahankan sama supaya hasil Go dan skrip
// Node bisa dibandingkan berdampingan selama masa shadow.

type smokePath struct {
	path  string
	label string
}

var smokeDeploymentPaths = []smokePath{
	{"/api/health/live", "live"},
	{"/api/health/ready", "ready"},
	{"/id", "public-home"},
	{"/id/catalog", "public-catalog"},
	{"/id/tracking", "public-tracking"},
	{"/portal/login", "portal-login"},
}

func runSmokeCmd(args []string) int {
	if len(args) == 0 {
		fmt.Fprintln(os.Stderr, "Pemakaian: atcell-ops smoke <deployment|render|perf> [flags]")
		return 2
	}
	switch args[0] {
	case "deployment":
		return runSmokeDeploymentCmd(args[1:])
	case "render":
		return runSmokeRenderCmd(args[1:])
	case "perf":
		return runPerfCmd(args[1:])
	default:
		fmt.Fprintf(os.Stderr, "subcommand smoke tidak dikenal: %s\n", args[0])
		return 2
	}
}

func runSmokeDeploymentCmd(args []string) int {
	timeoutSec := 15
	fs := flag.NewFlagSet("smoke deployment", flag.ContinueOnError)
	fs.IntVar(&timeoutSec, "timeout", timeoutSec, "timeout per request dalam detik")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	targets := fs.Args()
	if len(targets) == 0 {
		fmt.Fprintln(os.Stderr, "Usage: atcell-ops smoke deployment <base-url> [<base-url>]")
		return 2
	}
	client := &http.Client{
		Timeout: time.Duration(timeoutSec) * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	return jalankanSmokeDeployment(targets, client, os.Getenv, os.Stdout)
}

func jalankanSmokeDeployment(targets []string, client *http.Client, getenv func(string) string, out io.Writer) int {
	failed := false
	for _, target := range targets {
		base := strings.TrimSuffix(target, "/")
		fmt.Fprintf(out, "\n%s\n", base)
		for _, p := range smokeDeploymentPaths {
			ctx, batal := context.WithTimeout(context.Background(), 15*time.Second)
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+p.path, nil)
			if err != nil {
				fmt.Fprintf(out, "FAIL %s %v\n", p.label, err)
				failed = true
				batal()
				continue
			}
			resp, err := client.Do(req)
			batal()
			if err != nil {
				fmt.Fprintf(out, "FAIL %s %v\n", p.label, err)
				failed = true
				continue
			}
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			lenient := p.path == "/api/health/ready" && getenv("SMOKE_REQUIRE_READY") == "0"
			isRedirect := p.label == "portal-login" && resp.StatusCode >= 300 && resp.StatusCode < 400
			ok := isRedirect || resp.StatusCode == 200 || (lenient && resp.StatusCode == 503)
			verdict := "PASS"
			if !ok {
				verdict = "FAIL"
				failed = true
			}
			fmt.Fprintf(out, "%s %s %d\n", verdict, p.label, resp.StatusCode)
		}
	}
	if failed {
		return 1
	}
	return 0
}

type renderPage struct {
	path string
	keys []string
}

var smokeRenderPages = []renderPage{
	{"/id", []string{"At Cell", "Serpong"}},
	{"/en", []string{"At Cell", "Serpong"}},
	{"/id/catalog", []string{"At Cell"}},
	{"/id/tracking", []string{"SRV-"}},
	{"/id/trade-in", []string{"At Cell"}},
}

// nyalakanNextStart menyalakan `npx next start` dalam process group
// sendiri dan mengembalikan fungsi matikan yang membunuh seluruh grup,
// sama seperti detached spawn + process.kill(-pid) di skrip Node.
func nyalakanNextStart(dir string, port int) (*exec.Cmd, func(), error) {
	cmd := exec.Command("npx", "next", "start", "-p", fmt.Sprint(port))
	cmd.Dir = dir
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := cmd.Start(); err != nil {
		return nil, nil, err
	}
	matikan := func() {
		if cmd.Process == nil {
			return
		}
		if err := syscall.Kill(-cmd.Process.Pid, syscall.SIGTERM); err != nil {
			_ = cmd.Process.Signal(syscall.SIGTERM)
		}
		_ = cmd.Wait()
	}
	return cmd, matikan, nil
}

func tungguSehat(client *http.Client, base string, timeout time.Duration) error {
	_deadline := time.Now().Add(timeout)
	for time.Now().Before(_deadline) {
		resp, err := client.Get(base + "/api/health/live")
		if err == nil {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				return nil
			}
		}
		time.Sleep(500 * time.Millisecond)
	}
	return fmt.Errorf("server tidak siap")
}

func periksaHalamanRender(client *http.Client, base string, out io.Writer) int {
	gagal := 0
	for _, halaman := range smokeRenderPages {
		resp, err := client.Get(base + halaman.path)
		if err != nil {
			gagal++
			fmt.Fprintf(out, "FAIL %s status=0 ukuran=0KB konten hilang: %s\n", halaman.path, strings.Join(halaman.keys, ","))
			continue
		}
		body, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		html := string(body)
		var hilang []string
		for _, kunci := range halaman.keys {
			if !strings.Contains(html, kunci) {
				hilang = append(hilang, kunci)
			}
		}
		ok := resp.StatusCode == 200 && len(hilang) == 0
		if !ok {
			gagal++
		}
		verdict := "PASS"
		if !ok {
			verdict = "FAIL"
		}
		pesan := fmt.Sprintf("%s %s status=%d ukuran=%dKB", verdict, halaman.path, resp.StatusCode, (len(body)+512)/1024)
		if len(hilang) > 0 {
			pesan += fmt.Sprintf(" konten hilang: %s", strings.Join(hilang, ","))
		}
		fmt.Fprintln(out, pesan)
	}
	return gagal
}

func runSmokeRenderCmd(args []string) int {
	port := 3299
	dir := "."
	fs := flag.NewFlagSet("smoke render", flag.ContinueOnError)
	fs.IntVar(&port, "port", port, "port next start")
	fs.StringVar(&dir, "dir", dir, "direktori kerja berisi .next/BUILD_ID")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if _, err := os.Stat(filepath.Join(dir, ".next", "BUILD_ID")); err != nil {
		fmt.Fprintln(os.Stderr, "Build belum ada. Jalankan `npm run build` dulu.")
		return 1
	}
	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	client := &http.Client{Timeout: 30 * time.Second}
	_, matikan, err := nyalakanNextStart(dir, port)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Gagal menyalakan next start: %v\n", err)
		return 1
	}
	defer matikan()
	if err := tungguSehat(client, base, 30*time.Second); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return 1
	}
	fmt.Printf("Server siap %s; merender %d halaman...\n", base, len(smokeRenderPages))
	gagal := periksaHalamanRender(client, base, os.Stdout)
	if gagal == 0 {
		fmt.Println("SMOKE-RENDER: SEMUA PASS")
		return 0
	}
	fmt.Printf("SMOKE-RENDER: %d GAGAL\n", gagal)
	return 1
}

var perfPages = []string{"/id", "/id/catalog", "/id/tracking", "/id/trade-in", "/en"}

type perfMetric struct {
	perf float64
	a11y float64
	bp   float64
	seo  float64
	lcp  float64
	cls  float64
	tbt  float64
}

type lighthouseReport struct {
	Categories map[string]struct {
		Score *float64 `json:"score"`
	} `json:"categories"`
	Audits map[string]struct {
		NumericValue float64 `json:"numericValue"`
	} `json:"audits"`
}

func parseLighthouseReport(isi []byte) (perfMetric, error) {
	var laporan lighthouseReport
	if err := json.Unmarshal(isi, &laporan); err != nil {
		return perfMetric{}, err
	}
	skor := func(kunci string) (float64, error) {
		kategori, ok := laporan.Categories[kunci]
		if !ok || kategori.Score == nil {
			return 0, fmt.Errorf("kategori %s tidak ada di laporan", kunci)
		}
		return *kategori.Score * 100, nil
	}
	var m perfMetric
	var err error
	if m.perf, err = skor("performance"); err != nil {
		return m, err
	}
	if m.a11y, err = skor("accessibility"); err != nil {
		return m, err
	}
	if m.bp, err = skor("best-practices"); err != nil {
		return m, err
	}
	if m.seo, err = skor("seo"); err != nil {
		return m, err
	}
	m.lcp = laporan.Audits["largest-contentful-paint"].NumericValue
	m.cls = laporan.Audits["cumulative-layout-shift"].NumericValue
	m.tbt = laporan.Audits["total-blocking-time"].NumericValue
	return m, nil
}

func medianFloat(steps []float64) float64 {
	salinan := append([]float64(nil), steps...)
	sort.Float64s(salinan)
	return salinan[len(salinan)/2]
}

type perfBaris struct {
	halaman string
	perf    float64
	a11y    float64
	bp      float64
	seo     float64
	lcp     float64
	cls     float64
	tbt     float64
}

func formatBarisPerf(baris []perfBaris, out io.Writer) bool {
	fmt.Fprintln(out, "| Halaman | Perf | A11y | BP | SEO | LCP | CLS | TBT |")
	fmt.Fprintln(out, "|---|---|---|---|---|---|---|---|")
	lulus := true
	for _, b := range baris {
		fmt.Fprintf(out, "| %s | %.0f | %.0f | %.0f | %.0f | %.2fs | %.3f | %.0fms |\n",
			b.halaman, b.perf, b.a11y, b.bp, b.seo, b.lcp/1000, b.cls, b.tbt)
		if !(b.perf >= 90 && b.a11y >= 95 && b.bp >= 95 && b.seo >= 95 && b.lcp <= 2500 && b.cls <= 0.1 && b.tbt <= 200) {
			lulus = false
		}
	}
	if lulus {
		fmt.Fprintln(out, "\nTARGET (P>=90 A>=95 BP>=95 SEO>=95 LCP<=2.5s CLS<=0.1 TBT<=200ms): LULUS SEMUA")
	} else {
		fmt.Fprintln(out, "\nTARGET (P>=90 A>=95 BP>=95 SEO>=95 LCP<=2.5s CLS<=0.1 TBT<=200ms): ADA YANG DI BAWAH TARGET (lihat baris)")
	}
	return lulus
}

func cariChromium() string {
	for _, kandidat := range []string{"/usr/sbin/chromium", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"} {
		if _, err := os.Stat(kandidat); err == nil {
			return kandidat
		}
	}
	return ""
}

func runPerfCmd(args []string) int {
	port := 3210
	dir := "."
	runs := 3
	fs := flag.NewFlagSet("perf", flag.ContinueOnError)
	fs.IntVar(&port, "port", port, "port next start")
	fs.IntVar(&runs, "runs", runs, "jumlah run Lighthouse per halaman")
	fs.StringVar(&dir, "dir", dir, "direktori kerja berisi .next/BUILD_ID")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if _, err := os.Stat(filepath.Join(dir, ".next", "BUILD_ID")); err != nil {
		fmt.Fprintln(os.Stderr, "Build belum ada. Jalankan `npm run build` dulu.")
		return 1
	}
	chrome := cariChromium()
	if chrome == "" {
		fmt.Fprintln(os.Stderr, "Binary chromium tidak ditemukan.")
		return 1
	}
	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	_, matikan, err := nyalakanNextStart(dir, port)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Gagal menyalakan next start: %v\n", err)
		return 1
	}
	defer func() {
		matikan()
		fmt.Fprintln(os.Stderr, "server next start dimatikan")
	}()
	client := &http.Client{Timeout: 30 * time.Second}
	if err := tungguSehat(client, base, 30*time.Second); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return 1
	}
	outDir, err := os.MkdirTemp("", "lh-atcell-")
	if err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		return 1
	}
	defer os.RemoveAll(outDir)
	fmt.Printf("Server siap di %s; chromium: %s; halaman: %d; run: %d\n", base, chrome, len(perfPages), runs)

	lighthouseSekali := func(path string, runKe int) (perfMetric, error) {
		namaFile := "lh-" + strings.ReplaceAll(path, "/", "_") + "-" + fmt.Sprint(runKe) + ".json"
		outFile := filepath.Join(outDir, namaFile)
		lhArgs := []string{
			"--yes", "lighthouse@12",
			base + path,
			"--output=json", "--output-path=" + outFile,
			"--quiet",
			"--only-categories=performance,accessibility,best-practices,seo",
			"--form-factor=mobile",
			"--chrome-flags=--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage",
		}
		ctx, batal := context.WithTimeout(context.Background(), 120*time.Second)
		defer batal()
		cmd := exec.CommandContext(ctx, "npx", lhArgs...)
		var stdoutBuf, stderrBuf strings.Builder
		cmd.Stdout = &stdoutBuf
		cmd.Stderr = &stderrBuf
		if err := cmd.Run(); err != nil {
			return perfMetric{}, fmt.Errorf("lighthouse gagal utk %s run %d (%v):\nstdout: %s\nstderr: %s",
				path, runKe, err, tailString(stdoutBuf.String(), 500), tailString(stderrBuf.String(), 500))
		}
		isi, err := os.ReadFile(outFile)
		if err != nil {
			return perfMetric{}, fmt.Errorf("lighthouse gagal utk %s run %d (berkas laporan tidak ada): %v", path, runKe, err)
		}
		return parseLighthouseReport(isi)
	}

	var baris []perfBaris
	for _, halaman := range perfPages {
		var runsMetrics []perfMetric
		for i := 1; i <= runs; i++ {
			m, err := lighthouseSekali(halaman, i)
			if err != nil {
				fmt.Fprintln(os.Stderr, err.Error())
				return 1
			}
			runsMetrics = append(runsMetrics, m)
			fmt.Printf("  %s run %d: P%.0f A%.0f BP%.0f SEO%.0f LCP=%.2fs CLS=%.3f TBT=%.0fms\n",
				halaman, i, m.perf, m.a11y, m.bp, m.seo, m.lcp/1000, m.cls, m.tbt)
		}
		ambil := func(pilih func(perfMetric) float64) float64 {
			var steps []float64
			for _, m := range runsMetrics {
				steps = append(steps, pilih(m))
			}
			return medianFloat(steps)
		}
		baris = append(baris, perfBaris{
			halaman: halaman,
			perf:    ambil(func(m perfMetric) float64 { return m.perf }),
			a11y:    ambil(func(m perfMetric) float64 { return m.a11y }),
			bp:      ambil(func(m perfMetric) float64 { return m.bp }),
			seo:     ambil(func(m perfMetric) float64 { return m.seo }),
			lcp:     ambil(func(m perfMetric) float64 { return m.lcp }),
			cls:     ambil(func(m perfMetric) float64 { return m.cls }),
			tbt:     ambil(func(m perfMetric) float64 { return m.tbt }),
		})
	}
	fmt.Println()
	formatBarisPerf(baris, os.Stdout)
	return 0
}

func tailString(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[len(s)-n:]
}
