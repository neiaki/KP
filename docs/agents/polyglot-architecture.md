# Arsitektur Polyglot KP

Keputusan arsitektur: proyek ini **polyglot yang disengaja**. Tiap
bahasa menangani pekerjaan yang memang menjadi keunggulannya, core
aplikasi tetap satu bahasa, dan bahasa lain hanya masuk di tepi sistem
dengan kontrak dan alasan yang tertulis. Istilah praktiknya adalah
"right tool for the job" atau service khusus per bidang.

## Matriks bahasa per pekerjaan

| Pekerjaan | Bahasa dan bentuk | Alasan |
|---|---|---|
| UI, routing, Server Actions, auth, POS, inventaris, transaksi | TypeScript / Next.js (tetap, inti) | Satu sumber kebenaran untuk guard peran, RLS, dan invarian uang/stok. Memecahnya berarti menggandakan lapisan yang justru menjaga toko |
| Daemon dan CLI operasional: watchdog, reaper, smoke, backup/restore | Go, satu binary `services/ops-go/` | IO-bound dan terjadwal: satu binary statis tanpa runtime di host, retry dan logging terstruktur, compile cepat |
| Komputasi CPU murni katalog: tag dan filter | Rust, crate `services/shop-rs/` | Algoritma O(n) teruji dan terbenchmark. Belum diikat ke production karena pekerjaan CPU saat ini belum menuntutnya |
| Generate PDF dokumen (kandidat berikutnya) | Rust, service Typst terisolasi | Typst adalah mesin typesetting Rust yang deterministik untuk PDF server-side, pengganti headless browser |
| AI dan data: draf deskripsi berbantuan AI, pekerjaan ML/OCR masa depan | Python, service `services/ai-py/` | Ekosistem AI/data paling matang ada di Python: provider model, pemrosesan teks/gambar, prototyping cepat |
| Search katalog skala besar (kandidat masa depan) | Meilisearch (Rust, binary jadi) | Search engine siap pakai, bukan menulis search sendiri. Baru masuk akal bila katalog tumbuh ke ribuan produk |

## Aturan main polyglot di repo ini

1. **Inti tidak dipecah.** Auth, POS dengan kunci `FOR UPDATE`, IMEI,
   RLS, dan Server Actions tetap TypeScript. Service bahasa lain tidak
   menulis ke tabel inti secara langsung dan tidak melewati guard
   `requireWriteAccess`/`requireRole`.
2. **Service tepi selalu punya jalur tanpa service itu.** Template
   fallback untuk AI, skrip shell untuk pilot Go ops, algoritma TS
   untuk katalog. Matikan service bahasa lain dan toko tetap berjalan.
3. **Kontrak adalah API, bukan database bersama.** Service tepi
   menerima input lewat HTTP dan menjawab draf atau laporan. Tidak ada
   service yang membaca kredensial production di luar yang memang
   menjadi tugasnya, dan tidak ada yang memegang `service_role`.
4. **Tiap service membawa test dan build-nya sendiri.** Go memakai
   `go vet` dan `go test`, Rust memakai `cargo fmt`, clippy, dan test,
   Python memakai pytest. Workflow CI pilot bersifat aditif dan bukan
   required check, mengikuti pelajaran branch protection di repo ini.
5. **Promosi service adalah keputusan terpisah.** Pilot offline atau
   shadow dulu, paritas atau benchmark terukur, baru wiring ke
   production dengan healthcheck dan rollback yang tertulis di README
   service-nya.
6. **Bahasa baru selalu butuh pekerjaan nyata baru.** Menambah bahasa
   untuk pekerjaan yang sama persis dengan bahasa lama adalah biaya
   toolchain permanen tanpa manfaat. Bila syarat aktivasi sebuah
   service tidak terpenuhi, service itu tetap pilot yang jujur.

## Inventaris service saat ini

| Service | Lokasi | Status |
|---|---|---|
| Aplikasi Next.js (inti) | root repo | Production |
| `atcell-ops` | `services/ops-go/` | Pilot shadow Go: watchdog, reaper, smoke, restore-storage verify |
| `atcell-shop-rs` | `services/shop-rs/` | Pilot Rust teruji, belum terhubung ke aplikasi |
| `atcell-ai-py` | `services/ai-py/` | Pilot Python: draf deskripsi AI dengan fallback template, belum dipanggil Next.js |

Perawatan mingguan service pilot tercakup Loop 1 di
`docs/agents/loop-engineering.md`: tick terjadwal menjalankan test Go
dan Rust bila disentuh commit terbaru, dan ikut memeriksa service
Python bila automation berikutnya diperbarui untuk itu.
