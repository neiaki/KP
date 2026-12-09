//! Benchmark deterministik: port naif dari `tagForUnit` TypeScript
//! (hitung ulang per unit, O(n^2)) melawan `tags_for_units` satu
//! pemindaian di crate ini (O(n)).
//!
//! Binary ini juga menjadi penjaga paritas: kedua implementasi wajib
//! menghasilkan tag yang sama persis pada data yang sama, kalau tidak
//! proses berhenti dengan assert. Jalankan dengan:
//!   cargo run --release --bin shop-bench

use std::collections::HashMap;
use std::time::Instant;

use atcell_shop_rs::{filter_indices, tags_for_units, CardRow, UnitRow};

/// Port lurus dari tagForUnit di src/lib/shop.ts, satu unit per panggilan.
fn tag_naif(unit: &UnitRow, all: &[UnitRow]) -> Option<&'static str> {
    let product_id = unit.product_id?;
    if unit.status != "available" || all.is_empty() {
        return None;
    }
    let mut sold: HashMap<i64, usize> = HashMap::new();
    for u in all {
        if u.status == "sold" {
            if let Some(pid) = u.product_id {
                *sold.entry(pid).or_insert(0) += 1;
            }
        }
    }
    let mut best_id = -1i64;
    let mut best_count = 0usize;
    // Urutan iterasi HashMap di Rust tidak deterministik, jadi seri di
    // data benchmark ini diselesaikan dengan urutan kemunculan pertama
    // yang sama seperti Map di TS, bukan andalan urutan HashMap.
    let mut seen: Vec<i64> = Vec::new();
    for u in all {
        if let Some(pid) = u.product_id {
            if sold.contains_key(&pid) && !seen.contains(&pid) {
                seen.push(pid);
            }
        }
    }
    for pid in seen {
        let count = sold[&pid];
        if count > best_count {
            best_count = count;
            best_id = pid;
        }
    }
    if best_count > 0 && product_id == best_id {
        return Some("bestseller");
    }
    let available = all
        .iter()
        .filter(|u| u.product_id == Some(product_id) && u.status == "available")
        .count();
    if available == 1 {
        return Some("laststock");
    }
    None
}

fn tags_naif(all: &[UnitRow]) -> Vec<Option<&'static str>> {
    all.iter().map(|u| tag_naif(u, all)).collect()
}

/// Pembangkit deterministik sederhana (LCG) supaya angka benchmark
/// bisa dibandingkan antar mesin dan antar commit.
fn buat_data(n: usize) -> Vec<UnitRow> {
    let mut state: u64 = 0x853c49e6748fea9b;
    let mut berikutnya = move || {
        state = state
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (state >> 33) as usize
    };
    let jumlah_produk = (n / 5).max(1) as i64;
    (0..n)
        .map(|i| {
            let product_id = if i % 37 == 36 {
                None
            } else {
                Some((berikutnya() % jumlah_produk as usize) as i64 + 1)
            };
            let status = match berikutnya() % 10 {
                0..=5 => "available",
                6..=8 => "sold",
                _ => "in_service",
            };
            UnitRow {
                product_id,
                status: status.to_string(),
            }
        })
        .collect()
}

fn checksum(tags: &[Option<&'static str>]) -> usize {
    tags.iter().filter(|t| t.is_some()).count()
}

fn bench_tags(n: usize) {
    let data = buat_data(n);
    let naif = tags_naif(&data);
    let cepat = tags_for_units(&data);
    assert_eq!(naif, cepat, "paritas naif vs cepat gagal pada n={n}");

    let reps = (20_000 / n.max(1)).max(1);
    let mulai = Instant::now();
    for _ in 0..reps {
        std::hint::black_box(tags_naif(&data));
    }
    let durasi_naif = mulai.elapsed();
    let mulai = Instant::now();
    for _ in 0..reps {
        std::hint::black_box(tags_for_units(&data));
    }
    let durasi_cepat = mulai.elapsed();
    let kali = durasi_naif.as_secs_f64() / durasi_cepat.as_secs_f64().max(f64::MIN_POSITIVE);
    println!(
        "tag      n={n:>6} reps={reps:>3}  naif={:>10.2}ms  cepat={:>9.2}ms  speedup={kali:>7.1}x  bertanda={}",
        durasi_naif.as_secs_f64() * 1e3,
        durasi_cepat.as_secs_f64() * 1e3,
        checksum(&cepat)
    );
}

fn bench_filter() {
    let merek = ["Apple", "Samsung", "Xiaomi", "Oppo", "Vivo"];
    let owned: Vec<(String, String, String, String)> = (0..500)
        .map(|i| {
            (
                merek[i % merek.len()].to_string(),
                if i % 3 == 0 {
                    "second".to_string()
                } else {
                    "new".to_string()
                },
                format!("Model Galaxy iPhone{i}"),
                format!("Spe GB RAM varian {i}"),
            )
        })
        .collect();
    let items: Vec<CardRow<'_>> = owned
        .iter()
        .map(|(b, c, m, s)| CardRow {
            brand: b,
            condition: c,
            model_name: m,
            specs: s,
        })
        .collect();
    let reps = 5_000;
    let mulai = Instant::now();
    let mut total = 0usize;
    for _ in 0..reps {
        total += filter_indices(&items, "all", "all", "iphone").len();
    }
    let durasi = mulai.elapsed();
    println!(
        "filter   n=   500 reps={reps}  total={}ms  per_panggilan={:.3}us  hasil_per_panggilan={}",
        durasi.as_secs_f64() * 1e3,
        durasi.as_secs_f64() * 1e6 / reps as f64,
        total / reps
    );
}

fn main() {
    println!("atcell-shop-rs benchmark (naif TS-port vs satu pemindaian O(n))");
    bench_tags(500);
    bench_tags(5_000);
    bench_filter();
    println!("paritas: OK (naif == cepat pada semua data uji)");
}
