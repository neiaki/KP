# Dokumen At Cell

Indeks tunggal untuk seluruh dokumen repo. Mulai dari sini kalau mencari
spesifikasi produk, acuan teknis, atau runbook operasional.

Bila `produk/PRD-AtCell.md` dan `produk/requirement-2.0.md` berbeda, PRD yang
menang untuk visi dan cakupan produk, sedangkan SRS aktif yang menang untuk
detail kebutuhan FR/NFR. `arsip/requirement.md` tidak pernah menjadi acuan.

Kolom Jenis memakai klasifikasi Diataxis (tutorial, how-to, reference,
explanation) ditambah kategori khusus repo ini (PRD, SRS, runbook,
postmortem, status). Kolom Status membedakan dokumen aktif, arsip yang
digantikan, dan usulan yang belum disetujui owner.

## Produk dan kebutuhan

| File | Jenis | Status | Isi |
|---|---|---|---|
| `produk/PRD-AtCell.md` | PRD (explanation + reference) | Aktif | Product Requirements Document: visi, fitur inti, user flow, dan arsitektur Next.js + Supabase |
| `arsip/requirement.md` | SRS (reference) | Arsip, digantikan SRS aktif | SRS v1: aktor Sales/Teknisi/Pelanggan, modul IMEI, servis, dan trade-in. Dipertahankan sebagai arsip, bukan acuan aktif |
| `produk/requirement-2.0.md` | SRS (reference) | Aktif | SRS aktif: aktor Admin/Owner/Sales/Teknisi/Pelanggan, FR/NFR, etalase multibahasa, dan dashboard |
| `produk/USE-CASE-AtCell.md` | Reference | Aktif | Kemampuan per aktor dari membuka web sampai seluruh menu portal, tanpa kode bernomor |
| `produk/ROADMAP-MARKETPLACE.md` | Explanation + roadmap | Draf, menunggu keputusan owner | Roadmap mengubah At Cell menjadi marketplace multi-penjual: keputusan awal, fondasi tenant, onboarding dan moderasi penjual, escrow dan split payment, fulfilment dan sanggahan, settlement, sampai kriteria membuka pendaftaran publik |
| `produk/trade-in-dinamis.md` | Explanation + reference | Aktif | Desain trade-in dinamis: model dan harga dari katalog, aturan taksiran sebagai data settings, fase implementasi, dan batasan yang tidak berubah |

## Teknis dan operasional

| File | Jenis | Status | Isi |
|---|---|---|---|
| `operasional/DEPLOYMENT-REDUNDANCY.md` | How-to / runbook | Aktif | Deployment Coolify, migrasi Supabase, DNS, health check, akses panel, backup, restore, dan rollback |
| `operasional/INCIDENT-503-POOLER.md` | Postmortem + how-to pemulihan | Aktif | Panduan diagnosis dan pemulihan situs 503 `no available server` karena pooler Supavisor penuh, plus pencegahan |
| `operasional/DB-INTEGRITY.md` | Explanation + reference | Usulan, belum disetujui owner | Usulan aturan integritas database dan runbook verifikasi di CI, Supabase lokal, atau PostgreSQL sekali pakai. Lampiran SQL usulan ada di `operasional/migrations-proposed/20261025090000_db_integrity.sql` dan sengaja disimpan terpisah agar tidak ikut ter-deploy sebagai migrasi yang disetujui |
| `operasional/VPS-HARDENING.md` | How-to / runbook | Aktif | Audit host production, pengerasan firewall dan SSH, batas resource, access log Traefik, dan rutinitas bulanan |
| `operasional/SECRET-ROTATION.md` | How-to / runbook | Aktif | Urutan mengganti secret yang pernah bocor beserta verifikasinya |
| `operasional/CSP.md` | Explanation + reference | Aktif | Content-Security-Policy berbasis nonce: directive, alasan, dan cara mengujinya |
| `operasional/ANDROID-APP.md` | How-to / runbook | Aktif | Build, signing, dan Digital Asset Links aplikasi Android `my.id.atcell` |
| `operasional/MIGRASI-POSTGRES-VPS.md` | Explanation + rencana migrasi | Draf, menunggu keputusan owner | Rencana meninggalkan Supabase ke PostgreSQL dan storage di VPS sendiri: inventaris pemakaian Supabase, pengganti auth dan storage, fase rehearsal sampai cutover, dan keputusan owner yang dibutuhkan |
| `operasional/RESEARCH-VPS-TUNING.md` | Research + reference | Aktif sebagai rujukan | Riset tuning VPS 2 GB untuk Next.js 16, Coolify, dan Postgres/Supabase: anggaran memori per container, rotasi log, health check, dan parameter Postgres, semuanya dengan sumber primer |
| `operasional/VPS-DB-BACKUP.md` | How-to / runbook | Aktif | Backup harian database Supabase ke PostgreSQL lokal di VPS: skrip, jadwal cron, verifikasi hitungan baris, restore manual, dan batasannya |
| `operasional/STAF.md` | How-to + runbook uji | Aktif | Panduan staf: publikasi model tanpa unit dan uji alur ber-kredensial |
| `STATUS.md` | Status / backlog | Aktif | Status repo, backlog terbuka, keputusan owner, dan urutan kerja yang disarankan |

## Untuk agen

| File | Jenis | Status | Isi |
|---|---|---|---|
| `agents/project-map.md` | Reference untuk agen | Aktif | Peta modul, alur data, sumber kebenaran, dan seam refactor |
| `agents/issue-tracker.md` | How-to untuk agen | Aktif | Konfigurasi GitHub Issues lewat `gh` CLI |
| `agents/triage-labels.md` | Reference untuk agen | Aktif | Pemetaan lima peran triage ke label GitHub repo |
| `agents/loop-engineering.md` | Reference untuk agen | Aktif | Protokol loop engineering repo: loop audit terjadwal read-only, loop burn-down backlog ber-pass maker dan checker, verifier gate, dan kondisi berhenti |
| `agents/polyglot-architecture.md` | Reference untuk agen | Aktif | Keputusan arsitektur polyglot: bahasa per bidang pekerjaan, aturan service tepi, dan inventaris service Go/Rust/Python |

## Catatan

- Dua mode aplikasi dijelaskan di [`../README.md`](../README.md) bagian
  Konfigurasi Supabase.
- `tests/docs-index.test.ts` menjaga indeks ini tetap memuat seluruh dokumen
  di `docs/` dan menolak tautan relatif yang menggantung.
- `tests/deployment-runbook.test.ts` menjaga daftar migration di
  `operasional/DEPLOYMENT-REDUNDANCY.md` tetap sinkron dengan
  `supabase/migrations/`.
- `tests/db-verification-runbook.test.ts` menjaga `operasional/DB-INTEGRITY.md`
  tetap memakai `VERIFY_DATABASE_URL` dan memuat semua query verifikasi 5.x.
- `tests/csp-doc.test.ts` menjaga `operasional/CSP.md` tetap sinkron dengan
  `src/lib/csp.ts`.
- Diagram UML sudah dihapus dari repo. Kemampuan per aktor tetap menjadi acuan
  di `produk/USE-CASE-AtCell.md`.
- Draf editorial lokal di `docs/Diagram/` sengaja di-gitignore dan tidak
  termasuk dokumentasi repo. Jangan menautkan draf itu dari dokumen tracked.
