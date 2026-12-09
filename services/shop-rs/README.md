# atcell-shop-rs (pilot Rust, belum diaktifkan di production)

Crate Rust yang memegang dua algoritma murni katalog dari
`src/lib/shop.ts` dengan semantik identik, tetapi dihitung untuk
seluruh daftar sekaligus dalam satu pemindaian:

- `tags_for_units`: tag `bestseller`/`laststock` per unit. Versi TS
  menghitung ulang dua pemindaian untuk setiap kartu, sehingga satu
  halaman katalog membayar kerja kuadratik terhadap jumlah unit.
- `filter_indices`: filter merek/kondisi/kata kunci yang sama dengan
  `filterItems`.

## Status jujur pilot ini

Crate ini **belum terhubung ke aplikasi Next.js yang live**. Itu
keputusan sadar dari audit kandidat Rust: aplikasi ini I/O-bound, dan
pekerjaan CPU katalog pada batas sekarang (500 unit publik) berada di
orde milidetik rendah. Memasang addon native atau WASM ke bundle
production sebelum angkanya menuntut akan menambah biaya build dan
deploy tanpa manfaat yang bisa dirasakan pengguna.

Yang sudah live dari pekerjaan ini adalah perbaikan algoritmanya di
TypeScript (`tagForUnit` kini satu pemindaian untuk dua hitungan).
Crate Rust adalah cermin teruji dari algoritma itu, siap diikat nanti
bila syarat di bawah terpenuhi.

## Angka benchmark (mesin pengembangan, 9 Des 2026)

`cargo run --release --bin shop-bench` menjalankan port lurus
algoritma TS saat ini sebagai pembanding pada data deterministik yang
sama, dan gagal keras bila hasilnya berbeda:

| Skenario | Naif (port TS) | Satu pemindaian (crate ini) |
|---|---|---|
| 500 unit, 40x | 217 ms total | 0,74 ms total |
| 5.000 unit, 4x | 8.767 ms total | 1,12 ms total |

Rasio ini pada dasarnya kemenangan algoritma O(n^2) menjadi O(n),
bukan semata kecepatan Rust. Pada 500 unit, versi naif mana pun
sudah hanya sekitar 5 ms per halaman, jadi manfaat pengguna dari
mengaktifkan Rust hari ini tetap belum terukur.

## Syarat aktivasi nanti (salah satu harus terpenuhi dengan data)

1. Jumlah unit katalog tumbuh jauh melewati batas publik sekarang dan
   profiling server menunjukkan pemindaian katalog sebagai hotspot
   nyata, lalu tag dihitung lewat napi-rs di server dengan fallback
   TypeScript dan benchmark end-to-end (bukan mikro) yang dipublikasikan.
2. Katalog tumbuh ke ribuan item dan filter terasa berat di browser,
   lalu filter dipindah ke WASM dengan jalur fallback TypeScript.
3. Muncul fitur pemrosesan batch baru yang memang CPU-bound, di mana
   crate ini menjadi rumah alaminya.

Sampai salah satu syarat itu terbukti, crate ini tetap di luar image
production dan di luar `Dockerfile.coolify`.

## Menjalankan dan merawat

Toolchain: rustup user-local atau `rust-toolchain` action di CI.
Komponen yang dibutuhkan: `rustfmt`, `clippy`.

```bash
cd services/shop-rs
make check     # fmt --check, clippy -D warnings, cargo test, benchmark
cargo test
cargo run --release --bin shop-bench
```

Perawatan rutin:

- Setiap perubahan pada `src/lib/shop.ts` untuk tag/filter wajib
  dicerminkan di crate ini pada commit yang sama, dan sebaliknya.
  Test di kedua sisi memakai kasus yang sama (seri bestseller,
  trade-in tanpa katalog, query multi-spasi).
- `Cargo.lock` di-commit seperti `go.sum` dan `bun.lock`.
- Audit dependensi crate dengan `cargo audit` bila tersedia di
  lingkungan operator; crate ini berdependensi nol untuk logika inti,
  jadi permukaan advisory-nya kecil secara konstruksi.
- Jangan menaikkan edisi Rust atau MSRV tanpa alasan; pin mengikuti
  toolchain stable saat ini.

## Test

Tujuh test unit mencakup: trade-in tanpa katalog tidak pernah
bertanda, unit tidak tersedia tidak bertanda, bestseller menang atas
laststock, laststock tepat satu unit, seri bestseller dimenangkan
produk pertama dalam urutan daftar, daftar kosong, dan filter
merek/kondisi/query termasuk normalisasi spasi.
