package main

import (
	"archive/tar"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"unicode"
)

// Porting mode verifikasi scripts/restore-storage.sh ke Go. Mode apply
// (unggah ke target) sengaja TIDAK diimplementasikan di pilot ini:
// subcommand menolaknya dengan pesan eksplisit supaya tidak ada jalur
// yang menyentuh jaringan target dari binary pilot.
//
// Yang dipertahankan persis dari shell: urutan pemeriksaan, kontrak
// arsip (metadata.sql, manifest.json, objek bucket/path), validasi nama
// anggota dan manifest, himpunan berkas harus sama dengan manifest,
// pemeriksaan ukuran dan SHA-256 per objek, pesan sukses, dan kode
// keluar 1 (konfigurasi/alat) serta 2 (arsip/manifest tidak valid).
//
// Dekripsi tetap lewat openssl eksternal dengan format yang sama
// (AES-256-CBC, PBKDF2 100000 iterasi, passphrase lewat stdin), supaya
// arsip buatan shell lama dan binary ini saling kompatibel selama masa
// shadow. Yang diganti Go adalah rantai jq/python3/sha256sum per objek.

type restoreVerifyConfig struct {
	archive             string
	passphrase          string
	passphraseHanyaDari string // label sumber untuk pesan error, bukan nilai
}

type manifestFile struct {
	Bucket   string  `json:"bucket"`
	Path     string  `json:"path"`
	Size     *int64  `json:"size"`
	Sha256   string  `json:"sha256"`
	Mimetype *string `json:"mimetype"`
}

type storageManifest struct {
	Created    *string        `json:"created"`
	SourceHost *string        `json:"source_host"`
	Buckets    []string       `json:"buckets"`
	Files      []manifestFile `json:"files"`
}

var polaNamaBucket = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
var polaSha256 = regexp.MustCompile(`^[0-9a-f]{64}$`)

type verifyFailure struct {
	code int
	msg  string
}

func gagalVerify(code int, format string, args ...any) *verifyFailure {
	return &verifyFailure{code: code, msg: fmt.Sprintf(format, args...)}
}

func karakterKontrolAda(s string) bool {
	for _, r := range s {
		if unicode.IsControl(r) {
			return true
		}
	}
	return false
}

// jalurAman setara def safe_path di jq: string tak kosong, tidak diawali
// slash, tanpa karakter kontrol, dan tidak ada segmen kosong, ".", "..".
func jalurAman(s string) bool {
	if s == "" || strings.HasPrefix(s, "/") || karakterKontrolAda(s) {
		return false
	}
	for _, segmen := range strings.Split(s, "/") {
		if segmen == "" || segmen == "." || segmen == ".." {
			return false
		}
	}
	return true
}

func validasiManifest(manifest storageManifest) bool {
	if manifest.Created == nil || manifest.SourceHost == nil {
		return false
	}
	if *manifest.SourceHost == "" || karakterKontrolAda(*manifest.SourceHost) {
		return false
	}
	if len(manifest.Buckets) == 0 {
		return false
	}
	bucketSet := map[string]bool{}
	for _, bucket := range manifest.Buckets {
		if !jalurAman(bucket) || !polaNamaBucket.MatchString(bucket) {
			return false
		}
		bucketSet[bucket] = true
	}
	terlihat := map[string]bool{}
	for _, file := range manifest.Files {
		if !jalurAman(file.Bucket) || !bucketSet[file.Bucket] || !jalurAman(file.Path) {
			return false
		}
		if !polaSha256.MatchString(file.Sha256) {
			return false
		}
		if file.Size != nil && *file.Size < 0 {
			return false
		}
		if file.Mimetype != nil && karakterKontrolAda(*file.Mimetype) {
			return false
		}
		kunci := file.Bucket + "/" + file.Path
		if terlihat[kunci] {
			return false
		}
		terlihat[kunci] = true
	}
	return true
}

func sha256Berkas(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// muatPassphraseRestore mengikuti rantai sumber yang sama dengan shell:
// berkas passphrase env STORAGE_PASSPHRASE_FILE, env STORAGE_PASSPHRASE,
// lalu OFFSITE_PASSPHRASE_FILE, lalu OFFSITE_PASSPHRASE. Flag eksplisit
// di depan semua itu. Nilai dari berkas dipangkas newline di ujung,
// seperti akuisisi $(cat berkas) di shell.
func muatPassphraseRestore(flagEnv, flagFile string) (string, string) {
	if flagFile != "" {
		if b, err := os.ReadFile(flagFile); err == nil {
			return strings.TrimRight(string(b), "\r\n"), "berkas flag"
		}
		return "", "berkas flag tidak terbaca"
	}
	if flagEnv != "" {
		return os.Getenv(flagEnv), "env flag"
	}
	if berkas := os.Getenv("STORAGE_PASSPHRASE_FILE"); berkas != "" {
		if b, err := os.ReadFile(berkas); err == nil {
			return strings.TrimRight(string(b), "\r\n"), "STORAGE_PASSPHRASE_FILE"
		}
		return "", "STORAGE_PASSPHRASE_FILE tidak terbaca"
	}
	if v := os.Getenv("STORAGE_PASSPHRASE"); v != "" {
		return v, "STORAGE_PASSPHRASE"
	}
	if berkas := os.Getenv("OFFSITE_PASSPHRASE_FILE"); berkas != "" {
		if b, err := os.ReadFile(berkas); err == nil {
			return strings.TrimRight(string(b), "\r\n"), "OFFSITE_PASSPHRASE_FILE"
		}
		return "", "OFFSITE_PASSPHRASE_FILE tidak terbaca"
	}
	if v := os.Getenv("OFFSITE_PASSPHRASE"); v != "" {
		return v, "OFFSITE_PASSPHRASE"
	}
	return "", ""
}

func runRestoreStorageCmd(args []string) int {
	arsip := os.Getenv("STORAGE_ARCHIVE")
	passEnv := ""
	passFile := ""
	apply := false
	verify := true
	fs := flag.NewFlagSet("restore-storage", flag.ContinueOnError)
	fs.StringVar(&arsip, "archive", arsip, "berkas arsip Storage .tar.enc (atau env STORAGE_ARCHIVE)")
	fs.StringVar(&passEnv, "passphrase-env", "", "nama variabel environment berisi passphrase (mengalahkan rantai env shell)")
	fs.StringVar(&passFile, "passphrase-file", "", "berkas berisi passphrase")
	fs.BoolVar(&verify, "verify", true, "mode verifikasi (satu-satunya mode pilot)")
	fs.BoolVar(&apply, "apply", false, "mode apply: DITOLAK pilot, pakai skrip shell")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if apply {
		fmt.Fprintln(os.Stderr, "GAGAL: mode apply belum diimplementasikan pilot Go. Pakai scripts/restore-storage.sh untuk apply; binary ini hanya memverifikasi.")
		return 2
	}
	if !verify {
		fmt.Fprintln(os.Stderr, "GAGAL: -verify=false tidak didukung pilot. Mode bawaan selalu verifikasi.")
		return 2
	}
	cfg := restoreVerifyConfig{archive: arsip}
	cfg.passphrase, cfg.passphraseHanyaDari = muatPassphraseRestore(passEnv, passFile)
	return jalankanVerifyRestoreStorage(cfg, os.Stdout, os.Stderr)
}

func jalankanVerifyRestoreStorage(cfg restoreVerifyConfig, out io.Writer, errOut io.Writer) int {
	fail := func(f *verifyFailure) int {
		fmt.Fprintf(errOut, "GAGAL: %s\n", f.msg)
		return f.code
	}
	if cfg.archive == "" {
		return fail(gagalVerify(1, "STORAGE_ARCHIVE wajib diisi (env atau flag -archive)."))
	}
	opensslPath, err := exec.LookPath("openssl")
	if err != nil {
		return fail(gagalVerify(1, "openssl tidak tersedia."))
	}
	if _, err := os.Stat(cfg.archive); err != nil {
		return fail(gagalVerify(1, "arsip Storage tidak ada: %s", cfg.archive))
	}
	sidecar := cfg.archive + ".sha256"
	if _, err := os.Stat(sidecar); err != nil {
		return fail(gagalVerify(1, "checksum %s.sha256 tidak ada. Arsip tidak bisa dibuktikan utuh.", filepath.Base(cfg.archive)))
	}
	if cfg.passphrase == "" {
		if cfg.passphraseHanyaDari != "" {
			return fail(gagalVerify(1, "passphrase enkripsi Storage tidak tersedia (%s).", cfg.passphraseHanyaDari))
		}
		return fail(gagalVerify(1, "passphrase enkripsi Storage tidak tersedia."))
	}

	// Checksum sidecar: token pertama adalah hash arsip. Nama berkas di
	// token kedua hanya dibaca untuk kompatibilitas format, tidak
	// dipercaya untuk membuka apa pun.
	isiSidecar, err := os.ReadFile(sidecar)
	if err != nil {
		return fail(gagalVerify(1, "checksum %s.sha256 tidak bisa dibaca.", filepath.Base(cfg.archive)))
	}
	kolom := strings.Fields(string(isiSidecar))
	if len(kolom) == 0 {
		return fail(gagalVerify(2, "checksum %s.sha256 tidak cocok. Arsip korup atau sudah diubah.", filepath.Base(cfg.archive)))
	}
	hashNyata, err := sha256Berkas(cfg.archive)
	if err != nil || !strings.EqualFold(hashNyata, kolom[0]) {
		return fail(gagalVerify(2, "checksum %s.sha256 tidak cocok. Arsip korup atau sudah diubah.", filepath.Base(cfg.archive)))
	}

	kerja, err := os.MkdirTemp("", "atcell-restore-verify-")
	if err != nil {
		return fail(gagalVerify(1, "direktori kerja sementara tidak bisa dibuat."))
	}
	defer os.RemoveAll(kerja)
	_ = os.Chmod(kerja, 0o700)

	arsipTar := filepath.Join(kerja, "arsip.tar")
	cmd := exec.Command(opensslPath, "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "100000",
		"-in", cfg.archive, "-out", arsipTar, "-pass", "stdin")
	cmd.Stdin = strings.NewReader(cfg.passphrase)
	var stderrBuf bytes.Buffer
	cmd.Stderr = &stderrBuf
	if err := cmd.Run(); err != nil {
		return fail(gagalVerify(2, "arsip tidak bisa didekripsi. Passphrase salah atau arsip rusak."))
	}

	// Pass 1: validasi semua anggota sebelum satu byte pun diekstrak,
	// persis urutan python3 di shell.
	daftar, failTar := daftarAnggotaTar(arsipTar)
	if failTar != nil {
		return fail(failTar)
	}
	for _, wajib := range []string{"metadata.sql", "manifest.json"} {
		if !daftar.reg[wajib] {
			return fail(gagalVerify(2, "arsip tidak memuat %s.", wajib))
		}
	}

	// Pass 2: ekstraksi reguler saja ke direktori kerja yang sudah
	// divalidasi. Nama sudah lolos pemeriksaan pass 1, dan gabungan
	// path diperiksa ulang terhadap direktori kerja.
	if f := ekstrakTar(arsipTar, kerja); f != nil {
		return fail(f)
	}

	manifestBytes, err := os.ReadFile(filepath.Join(kerja, "manifest.json"))
	if err != nil {
		return fail(gagalVerify(2, "manifest.json tidak bisa diekstrak."))
	}
	var manifest storageManifest
	if err := json.Unmarshal(manifestBytes, &manifest); err != nil {
		return fail(gagalVerify(2, "manifest Storage tidak valid."))
	}
	if !validasiManifest(manifest) {
		return fail(gagalVerify(2, "manifest Storage tidak valid."))
	}
	metadataBytes, err := os.ReadFile(filepath.Join(kerja, "metadata.sql"))
	if err != nil || !strings.Contains(string(metadataBytes), "storage.buckets") || !strings.Contains(string(metadataBytes), "storage.objects") {
		return fail(gagalVerify(2, "metadata.sql tidak memuat storage.buckets atau storage.objects."))
	}

	var dariManifest []string
	for _, file := range manifest.Files {
		dariManifest = append(dariManifest, file.Bucket+"/"+file.Path)
	}
	sort.Strings(dariManifest)
	var dariArsip []string
	for nama := range daftar.reg {
		if nama == "metadata.sql" || nama == "manifest.json" {
			continue
		}
		dariArsip = append(dariArsip, nama)
	}
	sort.Strings(dariArsip)
	if strings.Join(dariManifest, "\n") != strings.Join(dariArsip, "\n") {
		return fail(gagalVerify(2, "daftar berkas di arsip tidak sama dengan manifest."))
	}

	for _, file := range manifest.Files {
		berkas := filepath.Join(kerja, filepath.FromSlash(file.Bucket+"/"+file.Path))
		info, err := os.Stat(berkas)
		if err != nil || info.IsDir() {
			return fail(gagalVerify(2, "objek yang disebut manifest tidak ada: %s/%s", file.Bucket, file.Path))
		}
		if file.Size != nil && info.Size() != *file.Size {
			return fail(gagalVerify(2, "ukuran objek tidak cocok untuk %s/%s.", file.Bucket, file.Path))
		}
		hashObjek, err := sha256Berkas(berkas)
		if err != nil || hashObjek != file.Sha256 {
			return fail(gagalVerify(2, "SHA-256 objek tidak cocok untuk %s/%s.", file.Bucket, file.Path))
		}
	}

	fmt.Fprintf(out, "Verifikasi Storage LULUS: %d objek, %d bucket, checksum dan hash cocok.\n", len(manifest.Files), len(manifest.Buckets))
	fmt.Fprintln(out, "Mode verifikasi: tidak ada objek yang diunggah. Set ALLOW_STORAGE_RESTORE=YES untuk restore.")
	return 0
}

type daftarTar struct {
	reg map[string]bool
	dir map[string]bool
}

func daftarAnggotaTar(arsipTar string) (daftarTar, *verifyFailure) {
	hasil := daftarTar{reg: map[string]bool{}, dir: map[string]bool{}}
	f, err := os.Open(arsipTar)
	if err != nil {
		return hasil, gagalVerify(2, "arsip tidak bisa dibuka sebagai tar.")
	}
	defer f.Close()
	reader := tar.NewReader(f)
	for {
		header, err := reader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return hasil, gagalVerify(2, "arsip tidak bisa dibaca sebagai tar.")
		}
		nama := strings.TrimSuffix(header.Name, "/")
		rusak := nama == ""
		if !rusak {
			if strings.HasPrefix(nama, "/") || karakterKontrolAda(nama) {
				rusak = true
			} else {
				for _, segmen := range strings.Split(nama, "/") {
					if segmen == "" || segmen == "." || segmen == ".." {
						rusak = true
						break
					}
				}
			}
		}
		isDir := header.Typeflag == tar.TypeDir
		isReg := header.Typeflag == tar.TypeReg || header.Typeflag == tar.TypeRegA
		if rusak || (!isDir && !isReg) {
			return hasil, gagalVerify(2, "arsip memuat nama/entri yang tidak aman; restore dibatalkan.")
		}
		if hasil.reg[nama] || hasil.dir[nama] {
			return hasil, gagalVerify(2, "arsip memuat anggota ganda: %s", nama)
		}
		if isDir {
			hasil.dir[nama] = true
		} else {
			hasil.reg[nama] = true
		}
	}
	return hasil, nil
}

func ekstrakTar(arsipTar, tujuan string) *verifyFailure {
	f, err := os.Open(arsipTar)
	if err != nil {
		return gagalVerify(2, "arsip gagal diekstrak.")
	}
	defer f.Close()
	reader := tar.NewReader(f)
	for {
		header, err := reader.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return gagalVerify(2, "arsip gagal diekstrak.")
		}
		nama := strings.TrimSuffix(header.Name, "/")
		target := filepath.Join(tujuan, filepath.FromSlash(nama))
		rel, err := filepath.Rel(tujuan, target)
		if err != nil || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return gagalVerify(2, "arsip memuat nama/entri yang tidak aman; restore dibatalkan.")
		}
		switch header.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o700); err != nil {
				return gagalVerify(2, "arsip gagal diekstrak.")
			}
		case tar.TypeReg, tar.TypeRegA:
			if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
				return gagalVerify(2, "arsip gagal diekstrak.")
			}
			out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
			if err != nil {
				return gagalVerify(2, "arsip gagal diekstrak.")
			}
			if _, err := io.Copy(out, reader); err != nil {
				_ = out.Close()
				return gagalVerify(2, "arsip gagal diekstrak.")
			}
			_ = out.Close()
		default:
			return gagalVerify(2, "arsip memuat nama/entri yang tidak aman; restore dibatalkan.")
		}
	}
	return nil
}
