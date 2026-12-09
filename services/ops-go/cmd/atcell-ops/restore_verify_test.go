package main

import (
	"archive/tar"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const passphraseUji = "bukan-asli"

func tulisTarUji(t *testing.T, anggota map[string]string, urutan []string) []byte {
	t.Helper()
	var buf bytes.Buffer
	tw := tar.NewWriter(&buf)
	for _, nama := range urutan {
		isi := anggota[nama]
		header := &tar.Header{Name: nama, Mode: 0o600, Size: int64(len(isi)), Typeflag: tar.TypeReg}
		if err := tw.WriteHeader(header); err != nil {
			t.Fatal(err)
		}
		if _, err := tw.Write([]byte(isi)); err != nil {
			t.Fatal(err)
		}
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// buatArsipUji membuat arsip .tar.enc persis format production:
// metadata.sql, manifest.json, dan satu objek, dienkripsi openssl
// AES-256-CBC PBKDF2 100000, dengan sidecar sha256sum.
func buatArsipUji(t *testing.T, shaObjekDipalsukan bool, anggotaTambahan map[string]string) string {
	t.Helper()
	if _, err := exec.LookPath("openssl"); err != nil {
		t.Skip("openssl tidak tersedia di lingkungan test")
	}
	isiObjek := "abc"
	hashObjek := sha256.Sum256([]byte(isiObjek))
	hashTampil := hex.EncodeToString(hashObjek[:])
	if shaObjekDipalsukan {
		hashPalsu := sha256.Sum256([]byte("xyz"))
		hashTampil = hex.EncodeToString(hashPalsu[:])
	}
	manifest := fmt.Sprintf(`{"created":"2026-12-09T00:00:00Z","source_host":"contoh.supabase.co","buckets":["product-images"],"files":[{"bucket":"product-images","path":"a.jpg","size":3,"sha256":%q,"mimetype":"image/jpeg"}]}`, hashTampil)
	anggota := map[string]string{
		"metadata.sql":         "storage.buckets storage.objects\n",
		"manifest.json":        manifest,
		"product-images/a.jpg": isiObjek,
	}
	urutan := []string{"metadata.sql", "manifest.json", "product-images/a.jpg"}
	for nama, isi := range anggotaTambahan {
		anggota[nama] = isi
		urutan = append(urutan, nama)
	}
	tarBytes := tulisTarUji(t, anggota, urutan)

	dir := t.TempDir()
	tarPath := filepath.Join(dir, "arsip.tar")
	if err := os.WriteFile(tarPath, tarBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	encPath := filepath.Join(dir, "atcell-storage-uji.tar.enc")
	cmd := exec.Command("openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "100000",
		"-in", tarPath, "-out", encPath, "-pass", "env:UJI_PASS")
	cmd.Env = append(os.Environ(), "UJI_PASS="+passphraseUji)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("openssl enkripsi fixture gagal: %v\n%s", err, out)
	}
	encBytes, err := os.ReadFile(encPath)
	if err != nil {
		t.Fatal(err)
	}
	hashArsip := sha256.Sum256(encBytes)
	sidecar := fmt.Sprintf("%x  %s\n", hashArsip, filepath.Base(encPath))
	if err := os.WriteFile(encPath+".sha256", []byte(sidecar), 0o600); err != nil {
		t.Fatal(err)
	}
	return encPath
}

func jalankanVerifyUji(t *testing.T, arsip string) (int, string, string) {
	t.Helper()
	var out, errBuf bytes.Buffer
	cfg := restoreVerifyConfig{archive: arsip, passphrase: passphraseUji}
	exit := jalankanVerifyRestoreStorage(cfg, &out, &errBuf)
	return exit, out.String(), errBuf.String()
}

func TestVerifyRestoreStorageLulusUntukArsipSah(t *testing.T) {
	arsip := buatArsipUji(t, false, nil)
	exit, out, errText := jalankanVerifyUji(t, arsip)
	if exit != 0 {
		t.Fatalf("exit = %d, mau 0; stderr=%s", exit, errText)
	}
	if !strings.Contains(out, "Verifikasi Storage LULUS: 1 objek, 1 bucket") {
		t.Fatalf("pesan lulus salah: %s", out)
	}
}

func TestVerifyRestoreStorageMenolakHashObjekSalah(t *testing.T) {
	arsip := buatArsipUji(t, true, nil)
	exit, _, errText := jalankanVerifyUji(t, arsip)
	if exit != 2 || !strings.Contains(errText, "SHA-256 objek tidak cocok") {
		t.Fatalf("exit=%d stderr=%s", exit, errText)
	}
}

func TestVerifyRestoreStorageMenolakChecksumRusak(t *testing.T) {
	arsip := buatArsipUji(t, false, nil)
	if err := os.WriteFile(arsip+".sha256", []byte(strings.Repeat("0", 64)+"  "+filepath.Base(arsip)+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	exit, _, errText := jalankanVerifyUji(t, arsip)
	if exit != 2 || !strings.Contains(errText, "checksum") {
		t.Fatalf("exit=%d stderr=%s", exit, errText)
	}
}

func TestVerifyRestoreStorageMenolakAnggotaTidakAman(t *testing.T) {
	arsip := buatArsipUji(t, false, map[string]string{"../jahat.txt": "x"})
	exit, _, errText := jalankanVerifyUji(t, arsip)
	if exit != 2 || !strings.Contains(errText, "tidak aman") {
		t.Fatalf("exit=%d stderr=%s", exit, errText)
	}
}

func TestVerifyRestoreStorageMenolakModeApplyDiPilot(t *testing.T) {
	if exit := runRestoreStorageCmd([]string{"--apply"}); exit != 2 {
		t.Fatalf("exit = %d, mau 2 (apply ditolak pilot)", exit)
	}
}
