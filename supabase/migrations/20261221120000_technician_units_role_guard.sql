-- Penjaga peran pada cabang EXISTS policy units_staff.
--
-- Migrasi 20261220120000_technician_rls_narrowing sudah diterapkan ke
-- production (terverifikasi di supabase_migrations.schema_migrations).
-- Policy units_staff di sana memberi admin/sales semua baris, lalu cabang
-- EXISTS untuk unit yang IMEI-nya muncul di tiket milik pemanggil atau
-- tiket yang belum ditugaskan -- TANPA penjaga peran. Cabang itu dimaksudkan
-- hanya untuk technician, tetapi ditulis tanpa syarat peran.
--
-- Akibatnya laten: pelanggan yang punya tiket servis yang imei_or_sn-nya
-- kebetulan cocok dengan IMEI sebuah unit akan membaca unit itu lewat
-- PostgREST langsung (termasuk purchase_cost dan IMEI utuh), padahal
-- customer seharusnya membaca 0 baris inventory_units. Probe production
-- read-only menunjukkan 0 baris untuk customer saat ini hanya karena tidak
-- ada tiket customer yang imei_or_sn-nya cocok dengan unit mana pun --
-- bukan karena policy-nya benar. Begitu ada satu tiket yang cocok, cabang
-- itu membuka unitnya.
--
-- Migrasi ini hanya menambah penjaga peran technician pada cabang EXISTS
-- dan men-trim imei_or_sn tiket saat mencocokkan (jalur aplikasi selalu
-- men-trim, tetapi baris lama dari jalur lain bisa membawa spasi). Policy
-- ini strictly lebih sempit dari sebelumnya:
--   * admin/sales tetap melihat semua baris (cabang pertama tidak berubah);
--   * technician tetap melihat unit yang tertaut tiketnya sendiri atau
--     tiket yang belum ditugaskan;
--   * customer dan anon tidak lagi bisa masuk lewat cabang EXISTS.
--
-- Yang SENGAJA tidak diubah di migrasi ini (keputusan owner terpisah):
--   * tickets_staff_update tetap is_staff() (usulan A2: persempit ke
--     tiket teknisi sendiri/belum ditugaskan);
--   * products_public_read tetap is_active or is_staff() (usulan A3:
--     produk nonaktif hanya admin/sales);
--   * unit_status_audit/service_ticket_audit tetap is_staff() (usulan A4:
--     audit hanya admin).
-- Ketiganya dicatat di runbook sebagai keputusan terpisah, bukan
-- diselundupkan ke migrasi penjaga peran ini.
--
-- Wajib diterapkan setelah 20261220120000 (memakai
-- private.is_admin_or_sales() dari sana). Uji staging dulu; penerapan ke
-- production menunggu keputusan owner karena ini perubahan RLS.
-- Residu yang sama dengan 20261220120000 tetap berlaku: purchase_cost pada
-- unit yang tertaut tiket technician masih terbaca lewat PostgREST karena
-- grant SELECT per tabel untuk role authenticated bersama.

drop policy if exists units_staff on public.inventory_units;
create policy units_staff on public.inventory_units
  for select to authenticated
  using (
    (select private.is_admin_or_sales())
    or (
      (select private.get_my_role()) = 'technician'
      and exists (
        select 1
          from public.service_tickets t
         where btrim(t.imei_or_sn) = inventory_units.imei
           and (t.technician_id = (select auth.uid()) or t.technician_id is null)
      )
    )
  );
