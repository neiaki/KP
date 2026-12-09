//! Cermin Rust dari dua algoritma murni di `src/lib/shop.ts`:
//! penentuan tag kartu (`tagForUnit`) dan penyaringan kartu
//! (`filterItems`).
//!
//! Perbedaan yang disengaja dari versi TypeScript hanyalah bentuk:
//! versi TS menghitung tag per unit dengan memindai seluruh daftar untuk
//! setiap unit (O(n^2) di halaman katalog), sedangkan di sini semua tag
//! dihitung dalam satu pemindaian (O(n)) untuk seluruh daftar. Semantik
//! per unit dipertahankan persis, termasuk aturan seri bestseller:
//! produk pertama dalam urutan daftar yang mencapai penjualan tertinggi
//! yang menang, sama seperti iterasi Map pada versi TS.

use std::collections::HashMap;

/// Baris unit minimal yang dipakai perhitungan tag. Field lain pada
/// `InventoryUnit` TypeScript tidak memengaruhi tag.
pub struct UnitRow {
    pub product_id: Option<i64>,
    /// Status unit apa adanya dari database: "available", "sold", dst.
    pub status: String,
}

/// Tag untuk setiap unit, sejajar dengan urutan input.
/// Nilai yang mungkin: "bestseller", "laststock", atau None.
pub fn tags_for_units(units: &[UnitRow]) -> Vec<Option<&'static str>> {
    let mut sold_counts: HashMap<i64, usize> = HashMap::new();
    let mut sold_order: Vec<i64> = Vec::new();
    let mut available_counts: HashMap<i64, usize> = HashMap::new();

    for unit in units {
        let Some(product_id) = unit.product_id else {
            continue;
        };
        if unit.status == "sold" {
            let entry = sold_counts.entry(product_id).or_insert_with(|| {
                sold_order.push(product_id);
                0
            });
            *entry += 1;
        } else if unit.status == "available" {
            *available_counts.entry(product_id).or_insert(0) += 1;
        }
    }

    let mut best_id: i64 = -1;
    let mut best_count = 0usize;
    for product_id in &sold_order {
        let count = sold_counts[product_id];
        if count > best_count {
            best_count = count;
            best_id = *product_id;
        }
    }

    units
        .iter()
        .map(|unit| {
            let product_id = unit.product_id?;
            if unit.status != "available" {
                return None;
            }
            if best_count > 0 && product_id == best_id {
                return Some("bestseller");
            }
            if available_counts.get(&product_id).copied().unwrap_or(0) == 1 {
                return Some("laststock");
            }
            None
        })
        .collect()
}

/// Baris kartu minimal yang dipakai penyaringan katalog.
pub struct CardRow<'a> {
    pub brand: &'a str,
    pub condition: &'a str,
    pub model_name: &'a str,
    pub specs: &'a str,
}

/// Normalisasi query persis seperti `filterItems` di TS: trim, huruf
/// kecil, dan runtutan spasi apa pun menjadi satu spasi.
fn normalisasi_query(query: &str) -> String {
    query
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// Indeks kartu yang lolos filter merek, kondisi, dan kata kunci.
/// Merek "all" dan kondisi "all" tidak menyaring. Kata kunci kosong
/// meloloskan semua yang lolos dua filter pertama.
pub fn filter_indices(
    items: &[CardRow<'_>],
    brand: &str,
    condition: &str,
    query: &str,
) -> Vec<usize> {
    let q = normalisasi_query(query);
    let mut hasil = Vec::new();
    for (index, item) in items.iter().enumerate() {
        if brand != "all" && item.brand != brand {
            continue;
        }
        if condition != "all" && item.condition != condition {
            continue;
        }
        if q.is_empty()
            || item.model_name.to_lowercase().contains(&q)
            || item.brand.to_lowercase().contains(&q)
            || item.specs.to_lowercase().contains(&q)
        {
            hasil.push(index);
        }
    }
    hasil
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(product_id: Option<i64>, status: &str) -> UnitRow {
        UnitRow {
            product_id,
            status: status.to_string(),
        }
    }

    #[test]
    fn trade_in_tanpa_katalog_tidak_pernah_bertanda() {
        let units = vec![
            unit(None, "sold"),
            unit(None, "sold"),
            unit(None, "available"),
            unit(Some(1), "available"),
        ];
        assert_eq!(
            tags_for_units(&units),
            vec![None, None, None, Some("laststock")]
        );
    }

    #[test]
    fn unit_tidak_tersedia_tidak_bertanda() {
        let units = vec![unit(Some(1), "sold"), unit(Some(1), "in_service")];
        assert_eq!(tags_for_units(&units), vec![None, None]);
    }

    #[test]
    fn bestseller_menang_atas_laststock() {
        // Produk 1: pernah terjual 3 kali dan tersisa tepat 1 unit.
        let units = vec![
            unit(Some(1), "sold"),
            unit(Some(1), "sold"),
            unit(Some(1), "sold"),
            unit(Some(1), "available"),
            unit(Some(2), "available"),
            unit(Some(2), "available"),
        ];
        let tags = tags_for_units(&units);
        assert_eq!(tags[3], Some("bestseller"));
        assert_eq!(tags[4], None);
    }

    #[test]
    fn laststock_tepat_satu_unit_tersedia() {
        let units = vec![
            unit(Some(7), "available"),
            unit(Some(8), "available"),
            unit(Some(8), "available"),
        ];
        assert_eq!(tags_for_units(&units), vec![Some("laststock"), None, None]);
    }

    #[test]
    fn seri_bestseller_produk_pertama_yang_menang() {
        // Produk 5 dan 9 sama-sama terjual 2 kali. Produk 9 muncul
        // lebih dulu di daftar, jadi unit tersedia miliknyalah yang
        // mendapat bestseller, sama seperti urutan Map di TS.
        let units = vec![
            unit(Some(9), "sold"),
            unit(Some(5), "sold"),
            unit(Some(9), "sold"),
            unit(Some(5), "sold"),
            unit(Some(5), "available"),
            unit(Some(9), "available"),
        ];
        let tags = tags_for_units(&units);
        // Produk 5 kalah seri bestseller, tetapi unit tersedianya tepat
        // satu sehingga jatuh ke laststock, sama seperti TS.
        assert_eq!(tags[4], Some("laststock"));
        assert_eq!(tags[5], Some("bestseller"));
    }

    #[test]
    fn daftar_kosong_menghasilkan_daftar_kosong() {
        assert!(tags_for_units(&[]).is_empty());
    }

    #[test]
    fn filter_merek_kondisi_dan_query() {
        let items = vec![
            CardRow {
                brand: "Apple",
                condition: "new",
                model_name: "iPhone 15",
                specs: "128 GB",
            },
            CardRow {
                brand: "Samsung",
                condition: "second",
                model_name: "Galaxy S24",
                specs: "256 GB",
            },
            CardRow {
                brand: "Apple",
                condition: "second",
                model_name: "iPhone 12",
                specs: "64 GB",
            },
        ];
        assert_eq!(filter_indices(&items, "all", "all", ""), vec![0, 1, 2]);
        assert_eq!(filter_indices(&items, "Apple", "all", ""), vec![0, 2]);
        assert_eq!(filter_indices(&items, "all", "second", ""), vec![1, 2]);
        assert_eq!(
            filter_indices(&items, "all", "all", "  IPHONE   15 "),
            vec![0]
        );
        assert_eq!(filter_indices(&items, "all", "all", "256 gb"), vec![1]);
        assert!(filter_indices(&items, "Oppo", "all", "").is_empty());
    }
}
