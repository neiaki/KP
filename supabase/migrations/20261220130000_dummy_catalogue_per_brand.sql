-- Isi katalog contoh (dummy) per merek sampai tiap merek punya lima unit
-- available bila dihitung bersama unit aslinya.
--
-- Latar. Owner mengizinkan data dummy hanya bila terbaca jelas sebagai
-- contoh oleh staf. Berkas ini menambah, per merek Apple, Samsung, Xiaomi,
-- Oppo, dan Vivo, satu produk contoh dan unit contoh sebanyak kekurangan
-- merek itu terhadap lima unit available asli (status available,
-- is_demo false, produk is_active). Merek yang sudah punya lima unit
-- available asli atau lebih tidak ditambah apa pun.
--
-- Penanda dummy ada tiga lapis dan ketiganya wajib selalu bersamaan:
--   1. Unit memakai is_demo = true. View v_public_inventory menyaring
--      unit demo keluar (where u.status = 'available' and
--      coalesce(u.is_demo, false) = false and p.is_active), POS menolak
--      penjualannya di src/lib/actions/pos.ts
--      (if (unit.isDemo) throw new Error("UNIT_IS_DEMO")), dan hitungan
--      stok dashboard tidak menghitungnya.
--   2. IMEI dummy tepat 15 digit dan diawali sepuluh angka nol
--      (0000000000 ditambah counter lima digit). IMEI asli tidak pernah
--      berbentuk itu, jadi baris dummy langsung dikenali dari nomornya.
--      Counter dibagi per merek: Apple 00001-00005, Samsung 00006-00010,
--      Xiaomi 00011-00015, Oppo 00016-00020, Vivo 00021-00025.
--   3. Nama model produk dummy diawali "CONTOH - " dan produknya
--      is_active = false. Tabel products tidak punya kolom is_demo
--      (hanya inventory_units dan transactions yang punya), jadi
--      penanda produk adalah awalan CONTOH dan status nonaktifnya.
--      Nonaktif membuat produk contoh tidak muncul di etalase publik
--      sama sekali, juga tidak sebagai kartu "belum ada unit"; di portal
--      Master Produk produk nonaktif tetap tampil dan kini berlabel
--      Contoh. Harga dan foto disalin dari src/lib/mock-data.ts
--      (initialProducts) dan berkas di public/products/ yang sudah ada.
--
-- Konsekuensi jujur yang wajib dipahami operator: karena view publik
-- mengecualikan unit demo, migrasi ini TIDAK mengubah jumlah unit yang
-- terlihat pengunjung di etalase. Yang berubah hanya sisi portal: staf
-- melihat produk dan unit Contoh per merek. Supaya dummy tampil sebagai
-- stok publik yang bisa dibeli, view harus diubah mengecualikan
-- penanda ini, dan itu sengaja tidak dilakukan di berkas ini. Risiko
-- perubahan view itu ada di laporan perubahan yang menyertai berkas ini.
--
-- Idempoten: produk contoh hanya dibuat bila model yang sama belum ada;
-- unit hanya dibuat sebanyak kekurangan terhadap lima dan bentrok IMEI
-- dilewati lewat on conflict do nothing. Dijalankan ulang tidak
-- menambah baris. purchase_cost unit contoh 0 karena tidak ada modal.
--
-- Cara menjalankan di production: tempel seluruh berkas ini lewat
-- Supabase SQL Editor, atau psql "$DATABASE_URL" -f berkas ini, setelah
-- menjalankan dua kueri hitung di bawah untuk mencatat angka sebelum.
-- Kueri sesudahnya wajib menunjukkan unit contoh benar-benar is_demo
-- dan produk contoh is_active false.
--
--   select p.brand, count(*) as unit_asli_available
--     from public.inventory_units u
--     join public.products p on p.id = u.product_id
--    where u.status = 'available' and not u.is_demo and p.is_active
--    group by p.brand order by p.brand;
--
--   select p.brand, p.model_name, p.is_active, u.imei, u.is_demo, u.status
--     from public.inventory_units u
--     join public.products p on p.id = u.product_id
--    where u.imei like '0000000000%'
--    order by u.imei;
--
-- Cara membatalkan seluruh tambahan berkas ini, urutan wajib unit dulu
-- karena product_id memakai on delete restrict:
--   delete from public.inventory_units where imei like '0000000000%';
--   delete from public.products
--    where lower(btrim(model_name)) like 'contoh -%';

-- Apple: CONTOH - iPhone 13 128GB (mock-data id 2, harga 9999000).
insert into public.products (
  brand, model_name, specs, default_price, image_url,
  official_images, second_images, is_active
)
select
  'Apple',
  'CONTOH - iPhone 13 128GB',
  'Midnight Black, Super Retina XDR OLED 6.1", A15 Bionic, Dual 12MP Camera',
  9999000,
  '/products/iphone-13-1.jpg',
  array['/products/iphone-13-1.jpg', '/products/iphone-13-2.jpg']::text[],
  '{}'::text[],
  false
where (
  select count(*)
    from public.inventory_units u
    join public.products p on p.id = u.product_id
   where lower(btrim(p.brand)) = 'apple'
     and p.is_active
     and u.status = 'available'
     and not u.is_demo
) < 5
  and not exists (
    select 1
      from public.products p
     where lower(btrim(p.brand)) = 'apple'
       and lower(btrim(p.model_name)) = lower(btrim('CONTOH - iPhone 13 128GB'))
  );

insert into public.inventory_units (
  product_id, imei, condition, status, is_demo, purchase_cost, selling_price
)
select p.id, v.imei, 'new', 'available', true, 0, 9999000
  from public.products p
  join (
    values
      (1, '000000000000001'),
      (2, '000000000000002'),
      (3, '000000000000003'),
      (4, '000000000000004'),
      (5, '000000000000005')
  ) as v(n, imei)
    on v.n <= greatest(0, 5 - (
      select count(*)
        from public.inventory_units u
        join public.products pr on pr.id = u.product_id
       where lower(btrim(pr.brand)) = 'apple'
         and pr.is_active
         and u.status = 'available'
         and not u.is_demo
    ))
 where lower(btrim(p.brand)) = 'apple'
   and lower(btrim(p.model_name)) = lower(btrim('CONTOH - iPhone 13 128GB'))
 on conflict (imei) do nothing;

-- Samsung: CONTOH - Galaxy A55 5G 8/256GB (mock-data id 4, harga 5999000).
insert into public.products (
  brand, model_name, specs, default_price, image_url,
  official_images, second_images, is_active
)
select
  'Samsung',
  'CONTOH - Galaxy A55 5G 8/256GB',
  'Awesome Iceblue, Super AMOLED 6.6" 120Hz, Exynos 1480, 50MP OIS',
  5999000,
  '/products/a55-1.jpg',
  array['/products/a55-1.jpg', '/products/a55-2.jpg']::text[],
  '{}'::text[],
  false
where (
  select count(*)
    from public.inventory_units u
    join public.products p on p.id = u.product_id
   where lower(btrim(p.brand)) = 'samsung'
     and p.is_active
     and u.status = 'available'
     and not u.is_demo
) < 5
  and not exists (
    select 1
      from public.products p
     where lower(btrim(p.brand)) = 'samsung'
       and lower(btrim(p.model_name)) = lower(btrim('CONTOH - Galaxy A55 5G 8/256GB'))
  );

insert into public.inventory_units (
  product_id, imei, condition, status, is_demo, purchase_cost, selling_price
)
select p.id, v.imei, 'new', 'available', true, 0, 5999000
  from public.products p
  join (
    values
      (1, '000000000000006'),
      (2, '000000000000007'),
      (3, '000000000000008'),
      (4, '000000000000009'),
      (5, '000000000000010')
  ) as v(n, imei)
    on v.n <= greatest(0, 5 - (
      select count(*)
        from public.inventory_units u
        join public.products pr on pr.id = u.product_id
       where lower(btrim(pr.brand)) = 'samsung'
         and pr.is_active
         and u.status = 'available'
         and not u.is_demo
    ))
 where lower(btrim(p.brand)) = 'samsung'
   and lower(btrim(p.model_name)) = lower(btrim('CONTOH - Galaxy A55 5G 8/256GB'))
 on conflict (imei) do nothing;

-- Xiaomi: CONTOH - 14 12/512GB (mock-data id 5, harga 11999000).
insert into public.products (
  brand, model_name, specs, default_price, image_url,
  official_images, second_images, is_active
)
select
  'Xiaomi',
  'CONTOH - 14 12/512GB',
  'Jade Green, LTPO OLED 6.36" 120Hz, Leica Summilux Lens, Snapdragon 8 Gen 3',
  11999000,
  '/products/xiaomi-14-1.jpeg',
  array['/products/xiaomi-14-1.jpeg', '/products/xiaomi-14-5.jpg', '/products/xiaomi-14-3.jpg']::text[],
  '{}'::text[],
  false
where (
  select count(*)
    from public.inventory_units u
    join public.products p on p.id = u.product_id
   where lower(btrim(p.brand)) = 'xiaomi'
     and p.is_active
     and u.status = 'available'
     and not u.is_demo
) < 5
  and not exists (
    select 1
      from public.products p
     where lower(btrim(p.brand)) = 'xiaomi'
       and lower(btrim(p.model_name)) = lower(btrim('CONTOH - 14 12/512GB'))
  );

insert into public.inventory_units (
  product_id, imei, condition, status, is_demo, purchase_cost, selling_price
)
select p.id, v.imei, 'new', 'available', true, 0, 11999000
  from public.products p
  join (
    values
      (1, '000000000000011'),
      (2, '000000000000012'),
      (3, '000000000000013'),
      (4, '000000000000014'),
      (5, '000000000000015')
  ) as v(n, imei)
    on v.n <= greatest(0, 5 - (
      select count(*)
        from public.inventory_units u
        join public.products pr on pr.id = u.product_id
       where lower(btrim(pr.brand)) = 'xiaomi'
         and pr.is_active
         and u.status = 'available'
         and not u.is_demo
    ))
 where lower(btrim(p.brand)) = 'xiaomi'
   and lower(btrim(p.model_name)) = lower(btrim('CONTOH - 14 12/512GB'))
 on conflict (imei) do nothing;

-- Oppo: CONTOH - Reno11 5G 8/256GB (mock-data id 6, harga 5999000).
insert into public.products (
  brand, model_name, specs, default_price, image_url,
  official_images, second_images, is_active
)
select
  'Oppo',
  'CONTOH - Reno11 5G 8/256GB',
  'Wave Green, AMOLED 6.7" 120Hz, Dimensity 8200, 50MP OIS, 67W SUPERVOOC',
  5999000,
  '/products/oppo-reno11-1.jpg',
  array['/products/oppo-reno11-1.jpg', '/products/oppo-reno11-3.png', '/products/oppo-reno11-4.jpg']::text[],
  '{}'::text[],
  false
where (
  select count(*)
    from public.inventory_units u
    join public.products p on p.id = u.product_id
   where lower(btrim(p.brand)) = 'oppo'
     and p.is_active
     and u.status = 'available'
     and not u.is_demo
) < 5
  and not exists (
    select 1
      from public.products p
     where lower(btrim(p.brand)) = 'oppo'
       and lower(btrim(p.model_name)) = lower(btrim('CONTOH - Reno11 5G 8/256GB'))
  );

insert into public.inventory_units (
  product_id, imei, condition, status, is_demo, purchase_cost, selling_price
)
select p.id, v.imei, 'new', 'available', true, 0, 5999000
  from public.products p
  join (
    values
      (1, '000000000000016'),
      (2, '000000000000017'),
      (3, '000000000000018'),
      (4, '000000000000019'),
      (5, '000000000000020')
  ) as v(n, imei)
    on v.n <= greatest(0, 5 - (
      select count(*)
        from public.inventory_units u
        join public.products pr on pr.id = u.product_id
       where lower(btrim(pr.brand)) = 'oppo'
         and pr.is_active
         and u.status = 'available'
         and not u.is_demo
    ))
 where lower(btrim(p.brand)) = 'oppo'
   and lower(btrim(p.model_name)) = lower(btrim('CONTOH - Reno11 5G 8/256GB'))
 on conflict (imei) do nothing;

-- Vivo: CONTOH - V30 5G 8/256GB (mock-data id 7, harga 5999000).
insert into public.products (
  brand, model_name, specs, default_price, image_url,
  official_images, second_images, is_active
)
select
  'Vivo',
  'CONTOH - V30 5G 8/256GB',
  'Waving Aqua, AMOLED 6.78" 120Hz 3D Curved, Snapdragon 7 Gen 3, 50MP OIS Aura Light',
  5999000,
  '/products/vivo-v30-2.jpg',
  array['/products/vivo-v30-2.jpg']::text[],
  '{}'::text[],
  false
where (
  select count(*)
    from public.inventory_units u
    join public.products p on p.id = u.product_id
   where lower(btrim(p.brand)) = 'vivo'
     and p.is_active
     and u.status = 'available'
     and not u.is_demo
) < 5
  and not exists (
    select 1
      from public.products p
     where lower(btrim(p.brand)) = 'vivo'
       and lower(btrim(p.model_name)) = lower(btrim('CONTOH - V30 5G 8/256GB'))
  );

insert into public.inventory_units (
  product_id, imei, condition, status, is_demo, purchase_cost, selling_price
)
select p.id, v.imei, 'new', 'available', true, 0, 5999000
  from public.products p
  join (
    values
      (1, '000000000000021'),
      (2, '000000000000022'),
      (3, '000000000000023'),
      (4, '000000000000024'),
      (5, '000000000000025')
  ) as v(n, imei)
    on v.n <= greatest(0, 5 - (
      select count(*)
        from public.inventory_units u
        join public.products pr on pr.id = u.product_id
       where lower(btrim(pr.brand)) = 'vivo'
         and pr.is_active
         and u.status = 'available'
         and not u.is_demo
    ))
 where lower(btrim(p.brand)) = 'vivo'
   and lower(btrim(p.model_name)) = lower(btrim('CONTOH - V30 5G 8/256GB'))
 on conflict (imei) do nothing;
