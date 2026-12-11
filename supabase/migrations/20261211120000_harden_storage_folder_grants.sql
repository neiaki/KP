-- Perketat permukaan Storage dan hak eksekusi fungsi trigger.
--
-- Temuan audit 2026-12-11:
--
-- 1. Policy tulis/ baca storage.objects di 0002 dan 20260927160000 hanya
--    memeriksa private.is_staff(). Aturan folder per staf (unggah hanya ke
--    folder berisi id profil pemanggil) selama ini hanya ditegakkan di
--    Server Action uploadPhoto/signPhotoPaths. JWT staf mana pun bisa
--    memanggil Storage API langsung untuk membaca semua objek privat,
--    menulis ke folder staf lain, atau menghapus foto bukti, melewati
--    pemeriksaan magic-byte aplikasi. Policy di bawah menegakkan aturan
--    yang sama di database: tulis/hapus hanya folder sendiri; baca hanya
--    folder sendiri atau path yang memang terpasang di photo_urls tiket /
--    trade-in (cermin aturan signPhotoPaths).
--
-- 2. Fungsi trigger SECURITY DEFINER dari 20261209130000 (db_integrity) dan
--    private.products_sales_column_guard tidak pernah di-revoke dari
--    PUBLIC/anon/authenticated, tidak seperti pola di 0002. EXECUTE dicabut
--    dari ketiganya; pemicu trigger tetap berjalan karena PostgreSQL tidak
--    menuntut hak EXECUTE dari pemicu untuk menjalankan fungsi trigger.
--
-- 3. generate_ticket_code() dan generate_invoice_number() mempertahankan
--    kode/nomor yang dikirim pemanggil bila tidak kosong. Jalur aplikasi
--    selalu mengirim kosong, jadi hanya inserter lain (mis. PostgREST
--    dengan policy tickets_staff_write) yang bisa memanfaatkan celah itu
--    untuk mencetak kode tebakan. Fungsi dibuat ulang agar kode selalu
--    digenerate, kecuali pemanggil adalah owner 'postgres' (seed migrasi
--    demo dan operator SQL tetap bisa memasok kode).
--
-- Prasyarat: migrasi ini diterapkan SETELAH 20261209130000_db_integrity
-- (fungsi-fungsi yang di-revoke dibuat di sana). Idempoten: policy
-- di-drop-if-exists lalu dibuat ulang dengan nama yang sama.

-- ---------------------------------------------------------------------------
-- 1) Folder-scope untuk bucket privat service-photos dan trade-in-photos.
--    Folder pertama pada nama objek adalah id profil pemilik folder,
--    sama seperti buildPhotoObjectKey di aplikasi. string_to_array dipakai
--    alih-alih storage.foldername() supaya migrasi juga jalan di PostgreSQL
--    polos tanpa schema storage terkelola (CI database-tests).
-- ---------------------------------------------------------------------------

drop policy if exists storage_staff_write on storage.objects;
create policy storage_staff_write on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('trade-in-photos', 'service-photos')
    and (select private.is_staff())
    and position('/' in name) > 0
    and (string_to_array(name, '/'))[1] = (select auth.uid()::text)
  );

drop policy if exists storage_staff_update on storage.objects;
create policy storage_staff_update on storage.objects
  for update to authenticated
  using (
    bucket_id in ('trade-in-photos', 'service-photos')
    and (select private.is_staff())
    and position('/' in name) > 0
    and (string_to_array(name, '/'))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id in ('trade-in-photos', 'service-photos')
    and (select private.is_staff())
    and position('/' in name) > 0
    and (string_to_array(name, '/'))[1] = (select auth.uid()::text)
  );

drop policy if exists storage_staff_delete on storage.objects;
create policy storage_staff_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('trade-in-photos', 'service-photos')
    and (select private.is_staff())
    and position('/' in name) > 0
    and (string_to_array(name, '/'))[1] = (select auth.uid()::text)
  );

drop policy if exists storage_staff_read on storage.objects;
create policy storage_staff_read on storage.objects
  for select to authenticated
  using (
    bucket_id in ('trade-in-photos', 'service-photos')
    and (select private.is_staff())
    and (
      (
        position('/' in name) > 0
        and (string_to_array(name, '/'))[1] = (select auth.uid()::text)
      )
      or exists (
        select 1 from public.service_tickets t
         where t.photo_urls @> to_jsonb(name)
      )
      or exists (
        select 1 from public.trade_in_records t
         where t.photo_urls @> to_jsonb(name)
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 2) Cabut EXECUTE fungsi trigger dari peran browser, pola yang sama
--    dengan process_trade_in_sale di 0002.
-- ---------------------------------------------------------------------------

revoke execute on function private.guard_transaction_item() from public, anon, authenticated;
grant execute on function private.guard_transaction_item() to service_role;

revoke execute on function private.mark_unit_sold_from_item() from public, anon, authenticated;
grant execute on function private.mark_unit_sold_from_item() to service_role;

revoke execute on function private.require_transaction_item_for_sold() from public, anon, authenticated;
grant execute on function private.require_transaction_item_for_sold() to service_role;

revoke execute on function private.prevent_sold_unit_edit() from public, anon, authenticated;
grant execute on function private.prevent_sold_unit_edit() to service_role;

revoke execute on function private.check_transaction_total() from public, anon, authenticated;
grant execute on function private.check_transaction_total() to service_role;

revoke execute on function private.guard_ticket_technician() from public, anon, authenticated;
grant execute on function private.guard_ticket_technician() to service_role;

revoke execute on function private.service_ticket_sales_guard() from public, anon, authenticated;
grant execute on function private.service_ticket_sales_guard() to service_role;

revoke execute on function private.guard_transaction_actor() from public, anon, authenticated;
grant execute on function private.guard_transaction_actor() to service_role;

revoke execute on function private.guard_profile_role() from public, anon, authenticated;
grant execute on function private.guard_profile_role() to service_role;

revoke execute on function private.products_sales_column_guard() from public, anon, authenticated;
grant execute on function private.products_sales_column_guard() to service_role;

-- ---------------------------------------------------------------------------
-- 3) Kode tiket dan nomor invoice selalu digenerate fungsi trigger,
--    kecuali pemanggil adalah owner 'postgres'.
-- ---------------------------------------------------------------------------

create or replace function public.generate_ticket_code()
returns trigger
language plpgsql
set search_path = public, private, pg_temp
as $$
declare
  -- Alfabet base32 tanpa I, L, O, U supaya easy dibaca dan ditulis di nota.
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  d text := to_char(now(), 'YYYYMMDD');
  raw bigint;
  suffix text := '';
  candidate text;
  g int;
begin
  -- Kode dari pemanggil hanya dihormati dari owner 'postgres' (seed migrasi
  -- demo dan operator SQL). Inserter lain selalu mendapat kode generate,
  -- supaya kode tebakan tidak bisa dicetak lewat jalur di luar aplikasi.
  if new.ticket_code is not null and new.ticket_code <> '' and current_user = 'postgres' then
    return new;
  end if;

  -- Serialisasi generator per hari tetap, dan unique index menjadi jaring pengaman.
  perform pg_advisory_xact_lock(hashtextextended('atcell-ticket-' || d, 0));
  loop
    -- gen_random_uuid() milik pg_catalog, jadi selalu tersedia tanpa extension
    -- dan tanpa menambah schema ke search_path fungsi ini, yang sengaja di-pin
    -- untuk mencegah search_path hijacking. 10 karakter hex pertama = 40 bit,
    -- cukup untuk 8 karakter base32. random() dihindari karena bisa diprediksi
    -- dari urutan pemanggilan.
    raw := ('x' || substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, 10))::bit(40)::bigint;
    suffix := '';
    for g in 0..7 loop
      suffix := suffix || substr(alphabet, (((raw >> (35 - 5 * g)) & 31)::int + 1), 1);
    end loop;

    candidate := 'SRV-' || d || '-' || suffix;
    exit when not exists (
      select 1 from public.service_tickets where ticket_code = candidate
    );
  end loop;
  new.ticket_code := candidate;
  return new;
end;
$$;

create or replace function public.generate_invoice_number()
returns trigger
language plpgsql
set search_path = public, private, pg_temp
as $$
declare d text := to_char(now(), 'YYYYMMDD'); candidate text;
begin
  -- Nomor dari pemanggil hanya dihormati dari owner 'postgres', sama seperti
  -- generate_ticket_code di atas.
  if new.invoice_number is not null and new.invoice_number <> '' and current_user = 'postgres' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('atcell-invoice-' || d, 0));
  loop
    candidate := 'INV-' || d || '-'
      || lpad(floor(random()*900000+100000)::int::text, 6, '0');
    exit when not exists (select 1 from public.transactions where invoice_number = candidate);
  end loop;
  new.invoice_number := candidate;
  return new;
end $$;
