-- Kembalikan pin search_path pada private.current_actor_id().
--
-- Migrasi 20261209130000 mengganti badan fungsi lewat CREATE OR REPLACE
-- tanpa klausul SET search_path, sehingga pin '' dari
-- 20261016081500_current_actor_id_search_path hilang dan advisor
-- function_search_path_mutable aktif lagi.
--
-- Sengaja memakai ALTER FUNCTION seperti preseden 20261016081500: hanya
-- atribut search_path yang diubah; badan fungsi, sifat STABLE, dan ACL
-- tidak ditulis ulang. Badan fungsi versi 20261209130000 hanya merujuk
-- current_setting(), auth.role(), auth.uid(), dan cast ::uuid dari
-- pg_catalog, jadi search_path kosong aman dan tidak mengubah perilaku.
--
-- Idempoten dan non-destruktif. File ini disiapkan di repo saja;
-- penerapan ke staging/production menunggu preflight dan jendela
-- maintenance owner, pola yang sama dengan 20261209130000.
alter function private.current_actor_id()
  set search_path = '';
