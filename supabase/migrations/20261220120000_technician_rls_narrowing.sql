-- Penyempitan SELECT RLS untuk peran technician.
--
-- Temuan audit run-4 (kp/database/rls-staff-select-technician-financial-exposure):
-- policy SELECT di tabel finansial memakai private.is_staff() yang mencakup
-- technician, dan grant SELECT tabel ke authenticated tidak dibatasi kolom.
-- Pemangkasan untuk technician selama ini hanya ada di kode aplikasi
-- (portal.ts membuang query transaksi, menolkan purchase_cost, menyaring unit
-- ke IMEI tiket). Siapa pun yang memegang JWT technician dan memanggil
-- PostgREST langsung mendapatkan purchase_cost dan IMEI utuh semua unit,
-- seluruh transaksi beserta nomor pelanggan, trade-in, dan baris profil staf
-- lain — melewati semua pemangkasan itu.
--
-- Migrasi ini memindahkan batas yang sama ke lapis database untuk jalur
-- baca langsung:
--   * transaksi dan itemnya: hanya admin/sales (plus pelanggan pemilik lewat
--     cabangnya yang sudah ada);
--   * trade-in: hanya admin/sales;
--   * unit: admin/sales semua baris; technician hanya unit yang IMEI-nya
--     muncul di tiket miliknya atau tiket yang belum ditugaskan;
--   * tiket: admin/sales semua; technician hanya tiket miliknya atau yang
--     belum ditugaskan (konsisten dengan penjaga updateTicket di aplikasi);
--   * profil: diri sendiri, admin/sales semua, technician sesama technician.
--
-- Sisa yang disengaja dan didokumentasikan: purchase_cost pada unit yang
-- memang terkait tiket technician masih terbaca lewat PostgREST karena
-- grant bersifat per tabel untuk role authenticated bersama, dan kolom
-- tidak dapat dibedakan per role lewat policy baris. Menutup sisa ini
-- butuh pemisahan grant/kolom tersendiri dan tidak termasuk migrasi ini.
--
-- Wajib diterapkan setelah 20261211130000. Uji staging (DATABASE_URL ke
-- database uji) sebelum production; perilaku yang berubah untuk technician:
-- daftar tiket di snapshot portal kini hanya tiket miliknya/belum ditugaskan
-- lewat jalur PostgREST, bukan semua tiket.

create or replace function private.is_admin_or_sales()
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select coalesce(private.get_my_role() in ('admin', 'sales'), false);
$$;
revoke execute on function private.is_admin_or_sales() from public;
grant execute on function private.is_admin_or_sales() to anon, authenticated, service_role;

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin_or_sales())
    or (
      (select private.get_my_role()) = 'technician'
      and role = 'technician'
    )
  );

drop policy if exists units_staff on public.inventory_units;
create policy units_staff on public.inventory_units
  for select to authenticated
  using (
    (select private.is_admin_or_sales())
    or exists (
      select 1
        from public.service_tickets t
       where t.imei_or_sn = inventory_units.imei
         and (t.technician_id = (select auth.uid()) or t.technician_id is null)
    )
  );

drop policy if exists tx_read on public.transactions;
create policy tx_read on public.transactions
  for select to authenticated
  using (select private.is_admin_or_sales())
    or customer_id = (select auth.uid());

drop policy if exists tx_items_read on public.transaction_items;
create policy tx_items_read on public.transaction_items
  for select to authenticated
  using (
    (select private.is_admin_or_sales())
    or exists (
      select 1
        from public.transactions t
       where t.id = transaction_items.transaction_id
         and t.customer_id = (select auth.uid())
    )
  );

drop policy if exists tradein_read on public.trade_in_records;
create policy tradein_read on public.trade_in_records
  for select to authenticated
  using ((select private.is_admin_or_sales()));

drop policy if exists tickets_read on public.service_tickets;
create policy tickets_read on public.service_tickets
  for select to authenticated
  using (
    (select private.is_admin_or_sales())
    or customer_id = (select auth.uid())
    or (
      (select private.get_my_role()) = 'technician'
      and (technician_id = (select auth.uid()) or technician_id is null)
    )
  );
