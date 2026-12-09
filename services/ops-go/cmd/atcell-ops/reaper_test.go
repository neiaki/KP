package main

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
)

func TestKandidatReaperUrutanDedupDanSesi(t *testing.T) {
	kasus := []struct {
		nama      string
		eksplisit string
		aplikasi  string
		mauLabel  []string
	}{
		{"6543 jadi sesi lalu utama", "", "postgres://u:p@host.pooler:6543/postgres", []string{"sesi", "utama"}},
		{"eksplisit menang dan sesi tetap dari aplikasi", "postgres://u:p@direct:5432/db", "postgres://u:p@host.pooler:6543/postgres", []string{"eksplisit", "sesi", "utama"}},
		{"port 5432 tidak diubah", "", "postgres://u:p@host.pooler:5432/postgres", []string{"utama"}},
		{"eksplisit sama dengan utama terdedup", "postgres://u:p@host:5432/db", "postgres://u:p@host:5432/db", []string{"eksplisit"}},
	}
	for _, tc := range kasus {
		t.Run(tc.nama, func(t *testing.T) {
			got := kandidatReaper(tc.eksplisit, tc.aplikasi)
			if len(got) != len(tc.mauLabel) {
				t.Fatalf("jumlah kandidat = %d (%v), mau %d", len(got), got, len(tc.mauLabel))
			}
			for i, label := range tc.mauLabel {
				if got[i].label != label {
					t.Fatalf("kandidat[%d].label = %q, mau %q", i, got[i].label, label)
				}
			}
		})
	}
	if got := urlSesi("postgres://u:p@host.pooler:6543/postgres?sslmode=require"); !strings.Contains(got, ":5432/postgres") {
		t.Fatalf("urlSesi query hilang: %s", got)
	}
}

func TestResolveDryRunDefaultPilotAman(t *testing.T) {
	if !resolveDryRun(false, "") {
		t.Fatal("tanpa --live harus dry-run")
	}
	if resolveDryRun(true, "") != false {
		t.Fatal("--live tanpa env harus boleh terminasi")
	}
	if !resolveDryRun(true, "1") {
		t.Fatal("REAPER_DRY_RUN=1 harus selalu menang")
	}
}

type dbPalsu struct {
	count  int
	total  int
	killed int
	errHit error
	errBas error

	hitungCalls int
	bersihCalls int
}

func (d *dbPalsu) countCandidates(_ context.Context, _ int) (int, error) {
	d.hitungCalls++
	return d.count, d.errHit
}

func (d *dbPalsu) terminateCandidates(_ context.Context, _ int) (int, int, error) {
	d.bersihCalls++
	return d.total, d.killed, d.errBas
}

func (d *dbPalsu) close() {}

func TestReaperDryRunTidakPernahTerminasi(t *testing.T) {
	var logBuf bytes.Buffer
	log := &lineLogger{sink: &logBuf, tag: "atcell-db-reaper"}
	db := &dbPalsu{count: 3}
	cfg := reaperConfig{batasMenit: 5, timeoutSec: 5}
	kandidat := []reaperCandidate{{label: "sesi", url: "postgres://u:p@host:5432/db"}}
	notifyCalls := 0
	exit := runReaperCore(cfg, log, kandidat, true, func(string) { notifyCalls++ },
		func(_ context.Context, _ string) (reaperDB, error) { return db, nil })
	if exit != 0 {
		t.Fatalf("exit = %d, mau 0", exit)
	}
	if db.hitungCalls != 1 || db.bersihCalls != 0 {
		t.Fatalf("dry-run harus hitung sekali dan tidak terminasi: hitung=%d bersih=%d", db.hitungCalls, db.bersihCalls)
	}
	if notifyCalls != 0 || !strings.Contains(logBuf.String(), "DRY RUN aktif") {
		t.Fatalf("dry-run notify=%d log=%s", notifyCalls, logBuf.String())
	}
}

func TestReaperLiveTerminasiSekaliDanNotify(t *testing.T) {
	var logBuf bytes.Buffer
	log := &lineLogger{sink: &logBuf, tag: "atcell-db-reaper"}
	db := &dbPalsu{total: 4, killed: 3}
	cfg := reaperConfig{batasMenit: 5, timeoutSec: 5}
	kandidat := []reaperCandidate{{label: "utama", url: "postgres://u:p@host:6543/db"}}
	var pesan string
	exit := runReaperCore(cfg, log, kandidat, false, func(teks string) { pesan = teks },
		func(_ context.Context, _ string) (reaperDB, error) { return db, nil })
	if exit != 0 || db.bersihCalls != 1 {
		t.Fatalf("exit=%d bersihCalls=%d", exit, db.bersihCalls)
	}
	if !strings.Contains(pesan, "membunuh 3 dari 4") {
		t.Fatalf("pesan notify = %q", pesan)
	}
}

func TestReaperSemuaKandidatGagalKodeKeluar(t *testing.T) {
	cfg := reaperConfig{batasMenit: 5, timeoutSec: 5}
	kandidat := []reaperCandidate{{label: "sesi", url: "postgres://u:RAHASIA@host:5432/db"}}
	penyambung := func(_ context.Context, _ string) (reaperDB, error) {
		return nil, errors.New("dial postgres://u:RAHASIA@host:5432/db gagal")
	}
	var logBuf bytes.Buffer
	log := &lineLogger{sink: &logBuf, tag: "atcell-db-reaper"}
	if exit := runReaperCore(cfg, log, kandidat, true, func(string) {}, penyambung); exit != 3 {
		t.Fatalf("dry exit = %d, mau 3", exit)
	}
	if strings.Contains(logBuf.String(), "RAHASIA") {
		t.Fatalf("kata sandi bocor ke log: %s", logBuf.String())
	}
	logBuf.Reset()
	if exit := runReaperCore(cfg, log, kandidat, false, func(string) {}, penyambung); exit != 4 {
		t.Fatalf("live exit = %d, mau 4", exit)
	}
	if exit := runReaperCore(cfg, log, nil, true, func(string) {}, penyambung); exit != 2 {
		t.Fatalf("tanpa kandidat exit = %d, mau 2", exit)
	}
}
