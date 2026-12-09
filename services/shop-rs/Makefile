# Pemeriksaan pilot Rust atcell-shop-rs.
# Butuh cargo, rustfmt, dan clippy di PATH.

.PHONY: test fmt-check clippy bench check

test:
	cargo test

fmt-check:
	cargo fmt --check

clippy:
	cargo clippy --all-targets -- -D warnings

bench:
	cargo run --release --bin shop-bench

check: fmt-check clippy test
