-- Role aplikasi non-owner untuk koneksi Drizzle (DATABASE_URL).
--
-- Selama ini aplikasi terhubung sebagai owner `postgres` lewat pooler.
-- Owner melewati RLS sepenuhnya dan juga memiliki hak atas schema auth,
-- jadi satu kebocoran DATABASE_URL atau satu Server Action tanpa guard
-- berarti akses tak terbatas termasuk hash kata sandi di auth.users.
-- Server Action tetap gerbang utama (requireWriteAccess + requireRole);
-- role ini adalah jaring kedua: BYPASSRLS hanya untuk DDL/DML public yang
-- memang dipakai aplikasi, tanpa hak owner dan tanpa akses schema auth.
--
-- Password TIDAK dibuat di berkas ini dan tidak boleh pernah dicantumkan
-- di repo. Setelah migration diterapkan, operator mengaktifkan login dan
-- memasang password lewat Dashboard (Database > Roles) atau ALTER ROLE di
-- SQL Editor, lalu mengganti user pada DATABASE_URL di platform menjadi
-- `atcell_app.<PROJECT-REF>` (format pooler untuk custom role; password
-- database project yang sama). Urutan aman: terapkan migration ini dulu,
-- baru ganti DATABASE_URL. Migration ini idempoten dan tidak mengubah data.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'atcell_app') then
    create role atcell_app nologin bypassrls;
  end if;
end $$;

-- Pastikan sifatnya selalu bypassrls walau role dibuat manual sebelumnya.
alter role atcell_app bypassrls;

grant usage on schema public to atcell_app;

grant select, insert, update, delete on all tables in schema public to atcell_app;
grant usage, select on all sequences in schema public to atcell_app;

-- Tabel/sequence baru dari migration berikutnya ikut tercakup tanpa
-- migration grant susulan. Default privileges berlaku untuk objek yang
-- dibuat role yang menjalankan ALTER ini (owner postgres).
alter default privileges in schema public
  grant select, insert, update, delete on tables to atcell_app;
alter default privileges in schema public
  grant usage, select on sequences to atcell_app;
