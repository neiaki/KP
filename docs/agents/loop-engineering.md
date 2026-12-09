# Loop Engineering untuk KP

Dokumen ini menerapkan loop engineering ke repo ini. Idenya, mengikuti
Addy Osmani, adalah berhenti menjadi pemberi prompt satu per satu dan
merancang sistem yang memberi prompt ke agen: loop adalah siklus
rekursif dengan tujuan jelas yang diulang agen sampai kondisi berhenti
terpenuhi. Dua hal yang membuat loop bisa dipercaya bukan promptnya,
melainkan verifiernya dan kondisi berhentinya.

Rujukan:

- Addy Osmani, "Loop Engineering":
  https://addyosmani.com/blog/loop-engineering/
- Addy Osmani, "Practical Loop Engineering":
  https://addyosmani.com/blog/practical-loop-engineering/

## Prinsip yang dipakai di KP

1. **Maker dan checker adalah agen berbeda.** Yang menulis perubahan
   tidak memeriksa perubahannya sendiri. Pemeriksaan dilakukan subagen
   terpisah terhadap diff, aturan `AGENTS.md`, dan test yang relevan.
2. **Verifier adalah gate repo, bukan penilaian agen.** Loop hanya
   boleh menyatakan selesai bila gate yang sudah ada hijau:
   `bun run test`, tsc, lint, build untuk aplikasi; `go vet` dan
   `go test` untuk `services/ops-go/`; test indeks docs untuk perubahan
   dokumentasi.
3. **Manusia tetap di outer loop.** Loop boleh berjalan tanpa manusia di
   langkah dalam, tetapi keputusan (prioritas, tradeoff, hal
   destruktif) selalu kembali ke owner. Hasil loop yang tidak bisa
   ditangani masuk triage di `docs/STATUS.md`, bukan dipaksakan.
4. **Setiap loop punya kondisi berhenti sebelum mulai.** Token tidak
   terbatas bukan alasan loop tanpa batas: jumlah iterasi, syarat
   berhenti, dan syarat eskalasi ditulis di muka.
5. **Satu iterasi, satu unit yang bisa diverifikasi.** Perbaikan
   digabung per item kecil dengan commit sendiri, supaya rollback cukup
   membatalkan satu commit.

## Loop 1: Audit read-only (terjadwal otomatis)

Automation `aut_25ae8f8e9001UM8LaIscW7WN7d`, berjalan tiap 6 jam sampai
2027-01-08, lalu berhenti sendiri. Prompt yang dikirim scheduler
memuat konteks penuh karena tick berikutnya tidak membaca percakapan
ini. Automation sebelumnya `aut_25ad70eb3001AquSt40S84USvQ` sudah
dihapus dan digantikan yang ini supaya tick ikut memeriksa pilot Go,
Rust, dan Python.

Satu tick hanya boleh:

1. Memeriksa `git status --short` dan posisi HEAD dibanding
   `origin/main`.
2. Memeriksa status CI GitHub untuk HEAD memakai SHA penuh.
3. Membandingkan pin `Dockerfile.coolify` dengan HEAD.
4. Mencatat file untracked yang belum teratasi, termasuk file workflow
   pilot yang menunggu scope token `workflow` untuk bisa di-push.
5. Bila commit sejak tick sebelumnya menyentuh `services/ops-go/`,
   menjalankan `go vet` dan `go test` pilot secara lokal. Bila
   menyentuh `services/shop-rs/`, menjalankan `cargo test` hanya bila
   cargo user-local sudah tersedia; bila tidak tersedia, tick mencatat
   itu tanpa memasang toolchain apa pun. Bila menyentuh
   `services/ai-py/` dan `.venv` ada di sana, menjalankan pytest pilot
   Python; bila tidak ada, tick mencatat itu tanpa memasang apa pun.
6. Melaporkan ringkas apa yang berubah sejak tick sebelumnya.

Tick otomatis dilarang mengedit, mengcommit, atau mempush kode;
men-deploy; menyentuh database atau secret; dan membuat file workflow.
Bila CI merah yang belum ditangani, ada file tracked yang kotor, atau
ada item yang butuh keputusan owner, tick berhenti pada laporan dengan
tanda `MEMBUTUH HUMAN`. Bila semua bersih, tick melaporkan singkat
bahwa tidak ada tindakan yang perlu diambil.

Cara berhenti lebih awal: minta pause atau delete automation
`aut_25ae8f8e9001UM8LaIscW7WN7d` di percakapan mana pun, atau pause dari
daftar automation. Automation ini tidak menjalankan kode atas nama
tick; ia hanya mengirim prompt audit ke sesi ini, dan satu-satunya
eksekusi yang diizinkan prompt itu adalah test lokal pilot
Go/Rust/Python yang tercatat di langkah 5 di atas.

## Loop 2: Burn-down backlog (diawasi manusia, manual)

Loop ini memang sengaja tidak dijadwalkan. Sebagian besar backlog di
`docs/STATUS.md` berhenti pada keputusan owner (D1 sampai D4, M, U1)
atau fakta eksternal (staging, kredensial, aset), sehingga loop
otomatis hanya akan berputar tanpa kemajuan. Loop 2 dimulai owner per
run, dengan bentuk tetap:

1. **Discover.** Baca `docs/STATUS.md` dan `docs/agents/project-map.md`.
   Klasifikasikan item berikutnya: siap dikerjakan, butuh keputusan
   owner, atau terblokir eksternal. Item yang butuh keputusan tidak
   pernah diambil loop.
2. **Plan.** Pilih tepat satu item siap. Tuliskan rencana satu sampai
   tiga kalimat dan gate yang membuktikan selesai.
3. **Execute (maker).** Implementasikan perubahan terkecil yang benar.
   Perubahan kecil langsung di `main` sesuai aturan repo; item yang
   butuh iterasi banyak memakai branch `feat/` atau `fix/`.
4. **Verify (checker).** Subagen terpisah membaca diff terhadap
   `AGENTS.md` dan test terkait, lalu gate penuh dijalankan: test,
   tsc, lint, build (dan `go vet`/`go test` khusus bila menyentuh
   `services/ops-go/`).
5. **Record.** Commit per item, perbarui `docs/STATUS.md` bila status
   item berubah, dan catat hasil gate di laporan run.
6. **Repeat atau stop.** Ulangi dari langkah 1 untuk item berikutnya.

Kondisi berhenti Loop 2, salah satu cukup:

- Maksimum 3 item selesai dalam satu run.
- Item berikutnya butuh keputusan owner.
- Gate gagal dua kali karena penyebab yang sama.
- Item menyentuh hal destruktif: migration schema ke production,
  `DROP`/`TRUNCATE`/`DELETE` tanpa syarat, restore backup, deploy,
  rotasi secret, atau perubahan pada invarian auth/POS/RLS tanpa
  checker yang secara eksplisit menyetujui.
- Tidak ada item siap yang tersisa; loop melaporkan antrean keputusan
  owner sebagai hasil akhirnya, bukan mengarang pekerjaan.

## Yang tidak pernah dilakukan loop

- Menghapus atau menamai ulang file/folder tanpa konfirmasi owner.
- Memasang package atau toolchain baru tanpa konfirmasi.
- Mengubah route, slug, atau label navigasi utama.
- Menjalankan perintah destruktif database atau deploy production.
- Menyatakan selesai berdasarkan bacaan ulang sendiri: selesai selalu
  berarti gate hijau dibaca dari output eksekusi, bukan dari kesan agen.
