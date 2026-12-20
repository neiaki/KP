import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/*
 * Penjaga sumber untuk migrasi 20261221120000_technician_units_role_guard.
 *
 * Migrasi itu menutup cabang EXISTS policy units_staff yang ditulis tanpa
 * penjaga peran di 20261220120000: pelanggan pemilik tiket yang
 * imei_or_sn-nya cocok dengan sebuah unit ikut membaca unit itu lewat
 * PostgREST. Perilaku database-nya diuji tests/rls-db.test.ts (skip tanpa
 * DATABASE_URL); test ini menjaga bentuk SQL-nya tetap persis scope yang
 * disetujui, supaya perubahan diam-diam tidak melebar ke policy lain.
 */

const repoFile = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

const migration = readFileSync(
  repoFile("../supabase/migrations/20261221120000_technician_units_role_guard.sql"),
  "utf8"
);
const runAll = readFileSync(repoFile("../supabase/RUN-ALL-PENDING.sql"), "utf8");
const runbook = readFileSync(
  repoFile("../docs/operasional/DEPLOYMENT-REDUNDANCY.md"),
  "utf8"
);
const ledger = readFileSync(repoFile("../supabase/migrations-ledger.snapshot"), "utf8");

test("units_staff hanya dibuka cabang EXISTS-nya untuk technician", () => {
  assert.match(migration, /drop policy if exists units_staff on public\.inventory_units;/);
  assert.match(
    migration,
    /create policy units_staff on public\.inventory_units\s+for select to authenticated/
  );
  // Cabang admin/sales tidak berubah: semua baris tetap terbaca.
  assert.match(migration, /\(select private\.is_admin_or_sales\(\)\)/);
  // Cabang EXISTS sekarang punya penjaga peran dan trim IMEI tiket.
  assert.match(migration, /\(select private\.get_my_role\(\)\) = 'technician'/);
  assert.match(migration, /btrim\(t\.imei_or_sn\) = inventory_units\.imei/);
  assert.match(
    migration,
    /t\.technician_id = \(select auth\.uid\(\)\) or t\.technician_id is null/
  );
});

test("migrasi penjaga peran tidak menyentuh policy keputusan owner lain", () => {
  // A2 (tickets_staff_update), A3 (products_public_read), dan A4 (audit)
  // adalah keputusan owner terpisah dan hanya boleh disebut di header,
  // bukan diubah SQL-nya di migrasi ini.
  assert.doesNotMatch(migration, /drop policy if exists tickets_staff_update/);
  assert.doesNotMatch(migration, /create policy tickets_staff_update/);
  assert.doesNotMatch(migration, /drop policy if exists products_public_read/);
  assert.doesNotMatch(migration, /create policy products_public_read/);
  assert.doesNotMatch(migration, /drop policy if exists unit_audit_read/);
  assert.doesNotMatch(migration, /drop policy if exists ticket_audit_read/);
  assert.match(migration, /tickets_staff_update tetap is_staff\(\)/);
  assert.match(migration, /products_public_read tetap/);
});

test("migrasi terdaftar di RUN-ALL, runbook, dan snapshot ledger (sudah diterapkan)", () => {
  assert.ok(
    runAll.includes(
      "-- BAGIAN 43 dari 43: 20261221120000_technician_units_role_guard"
    ),
    "RUN-ALL-PENDING.sql wajib memuat bagian 43 untuk migrasi penjaga peran"
  );
  assert.ok(
    runbook.includes("`20261221120000_technician_units_role_guard.sql`"),
    "runbook wajib menyebut berkas migrasi penjaga peran"
  );
  assert.ok(
    ledger.includes("20261221120000"),
    "migrasi penjaga peran sudah diterapkan, wajib tercatat di snapshot ledger"
  );
});

test("runbook menyatakan 20261221120000 sudah diterapkan ke production", () => {
  const barisGuard = runbook
    .split("\n")
    .find((l) => l.startsWith("| `20261221120000_technician_units_role_guard.sql`"));
  assert.ok(barisGuard, "baris runbook untuk 20261221120000 tidak ditemukan");
  assert.match(barisGuard, /Sudah diterapkan ke production/);
  assert.doesNotMatch(barisGuard, /Belum diterapkan ke production/);
});

test("runbook menyatakan 20261220120000 sudah diterapkan ke production", () => {
  const baris = runbook
    .split("\n")
    .find((l) => l.startsWith("| `20261220120000_technician_rls_narrowing.sql`"));
  assert.ok(baris, "baris runbook untuk 20261220120000 tidak ditemukan");
  assert.match(baris, /Sudah diterapkan ke production/);
  assert.doesNotMatch(baris, /Belum diterapkan ke production/);
});
