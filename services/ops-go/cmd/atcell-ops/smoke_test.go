package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func serverSmoke(readyStatus, loginStatus int) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/health/ready":
			w.WriteHeader(readyStatus)
		case "/portal/login":
			w.WriteHeader(loginStatus)
		default:
			w.WriteHeader(http.StatusOK)
		}
	}))
}

func clientSmoke() *http.Client {
	return &http.Client{
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}

func TestSmokeDeploymentSemuaPassTermasukLoginRedirect(t *testing.T) {
	srv := serverSmoke(200, 302)
	defer srv.Close()
	var out bytes.Buffer
	exit := jalankanSmokeDeployment([]string{srv.URL}, clientSmoke(), func(string) string { return "" }, &out)
	if exit != 0 {
		t.Fatalf("exit = %d, mau 0\n%s", exit, out.String())
	}
	if got := strings.Count(out.String(), "PASS "); got != 6 {
		t.Fatalf("jumlah PASS = %d, mau 6\n%s", got, out.String())
	}
}

func TestSmokeDeploymentReady503KetatDanLenient(t *testing.T) {
	srv := serverSmoke(503, 200)
	defer srv.Close()

	var out bytes.Buffer
	exit := jalankanSmokeDeployment([]string{srv.URL}, clientSmoke(), func(string) string { return "" }, &out)
	if exit != 1 || !strings.Contains(out.String(), "FAIL ready 503") {
		t.Fatalf("ketat: exit=%d out=\n%s", exit, out.String())
	}

	out.Reset()
	exit = jalankanSmokeDeployment([]string{srv.URL}, clientSmoke(),
		func(kunci string) string {
			if kunci == "SMOKE_REQUIRE_READY" {
				return "0"
			}
			return ""
		}, &out)
	if exit != 0 {
		t.Fatalf("lenient: exit=%d out=\n%s", exit, out.String())
	}
}

func TestSmokeDeploymentTanpaTargetKode2(t *testing.T) {
	if exit := runSmokeDeploymentCmd(nil); exit != 2 {
		t.Fatalf("exit = %d, mau 2", exit)
	}
}

func TestPeriksaHalamanRenderKontenKunci(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/id/catalog" {
			_, _ = w.Write([]byte("<html>kosong</html>"))
			return
		}
		_, _ = w.Write([]byte("<html>At Cell Serpong SRV-20260101-ABCDEFGH</html>"))
	}))
	defer srv.Close()
	var out bytes.Buffer
	gagal := periksaHalamanRender(srv.Client(), srv.URL, &out)
	if gagal != 1 {
		t.Fatalf("gagal = %d, mau 1\n%s", gagal, out.String())
	}
	if !strings.Contains(out.String(), "FAIL /id/catalog") {
		t.Fatalf("jalur gagal katalog hilang:\n%s", out.String())
	}
}

func TestParseLighthouseDanMedianDanTarget(t *testing.T) {
	isi := []byte(`{
		"categories": {
			"performance": {"score": 0.95},
			"accessibility": {"score": 0.98},
			"best-practices": {"score": 1},
			"seo": {"score": 1}
		},
		"audits": {
			"largest-contentful-paint": {"numericValue": 2000},
			"cumulative-layout-shift": {"numericValue": 0.05},
			"total-blocking-time": {"numericValue": 120}
		}
	}`)
	m, err := parseLighthouseReport(isi)
	if err != nil {
		t.Fatal(err)
	}
	if m.perf != 95 || m.lcp != 2000 || m.tbt != 120 {
		t.Fatalf("metrik salah: %+v", m)
	}
	if got := medianFloat([]float64{90, 70, 80}); got != 80 {
		t.Fatalf("median = %v, mau 80", got)
	}
	var out bytes.Buffer
	baris := []perfBaris{{halaman: "/id", perf: 95, a11y: 98, bp: 100, seo: 100, lcp: 2000, cls: 0.05, tbt: 120}}
	if !formatBarisPerf(baris, &out) {
		t.Fatalf("target seharusnya lulus:\n%s", out.String())
	}
	baris[0].cls = 0.5
	out.Reset()
	if formatBarisPerf(baris, &out) {
		t.Fatal("CLS 0.5 harus menggagalkan target")
	}
}
