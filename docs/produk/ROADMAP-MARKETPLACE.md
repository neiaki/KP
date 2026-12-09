# Roadmap Menjadikan At Cell Marketplace (DRAF)

Status: **draf roadmap untuk dibahas, bukan komitmen eksekusi.**
Dokumen ini menjawab pertanyaan "apa yang diperlukan untuk mengubah
At Cell dari toko tunggal menjadi marketplace" atas saran dosen
owner. Semua estimasi adalah orde besar untuk solo dev paruh waktu,
bukan janji tanggal. Keputusan owner di bagian akhir harus dijawab
sebelum Fase 1 dimulai.

## Kenapa marketplace secara struktural paling rumit

Toko tunggal punya satu penjual (kita), satu kasir, dan satu tanggung
jawab. Marketplace punya tiga sisi yang kepentingannya bisa bertabrakan:
pembeli, banyak penjual independen, dan platform yang memegang uang di
tengah. Karena itu masalah tersulitnya bukan katalog, melainkan empat
hal yang tidak ada di toko biasa:

1. **Uang pihak ketiga.** Dana pembeli harus ditahan (escrow), dipotong
   komisi platform, dan diteruskan ke penjual hanya setelah barang
   diterima. Alurnya harus bisa diaudit per rupiah.
2. **Kepercayaan dua arah.** Pembeli takut barang palsu atau unit cacat,
   penjual takut dana tidak cair. Keduanya butuh bukti: verifikasi
   penjual, status pengiriman, masa sanggah, dan arbitrase manusia.
3. **Kepemilikan berganda.** Setiap produk, unit, pesanan, dan rupiah
   harus selalu bisa menjawab "milik siapa".
4. **Tata kelola.** Penjual nakal, harga manipulatif, dan komplain
   konsumen menjadi tanggung jawab platform secara hukum, bukan hanya
   etika bisnis.

## Aset At Cell hari ini terhadap kebutuhan marketplace

| Kebutuhan marketplace | Kondisi sekarang | Jarak |
|---|---|---|
| Katalog produk dan unit berseri | Sudah kuat: model katalog global (`products`) plus unit fisik IMEI (`inventory_units`) | Kecil. Unit fisik adalah bentuk listing alami untuk HP, dan produk global menghindarkan duplikasi model antar penjual |
| Lingkaran servis dan garansi | Sudah ada tiket, status, foto kondisi, dan nota | Kecil: pola bukti foto dan status bisa dipakai ulang untuk sanggahan barang |
| Akun dan peran | Sudah ada peran staf/pelanggan dan login username | Sedang: belum ada entitas toko/penjual dan semenjak izin per toko |
| Keranjang dan checkout online | Belum ada. Penjualan saat ini lewat POS kasir | Besar: ini pembangunan baru penuh |
| Pembayaran online dan escrow | Belum ada. Uang tunai/transfer manual di luar sistem | Besar: wajib pakai split payment gateway, tidak pernah dibangun manual |
| Ongkos kirim dan resi | Belum ada. Pelacakan publik yang ada adalah resi servis internal | Besar: integrasi ongkir dan status pengiriman baru |
| Komisi dan settlement | Belum ada | Besar: ledger double-entry dan jadwal payout adalah subsistem keuangan baru |
| Moderasi dan sanggahan | Belum ada antrean moderasi | Besar: pekerjaan operasional manusia yang permanen |
| Notifikasi pembeli | Masih tautan WhatsApp manual yang diketik pelanggan | Sedang: bot WA Go adalah kandidat otomatisasi pada fase akhir |
| Search katalog | Filter `contains` di aplikasi | Kecil sekarang; Meilisearch baru masuk akal pada ribuan listing |

## Prinsip yang mengikat seluruh roadmap

1. **Kurasi dulu, terbuka belakangan.** Penjual awal adalah undangan
   dengan verifikasi penuh. Registrasi penjual publik dibuka hanya
   setelah moderasi terbukti sanggup, bukan sebagai fitur peluncuran.
2. **Uang tidak pernah lewat tangan kita sebagai kas manual.** Dana
   ditahan dan dibagi oleh payment gateway marketplace (contoh pola
   Xendit XenPlatform dengan sub-account penjual dan split rules, atau
   fitur marketplace Midtrans). Kita memegang ledger pencatatan, bukan
   rekening escrow sendiri.
3. **Satu variabel pada satu waktu.** Keputusan schema yang masih
   terbuka (D1 sampai D4 dan M), backup off-site yang belum terbukti
   (N7), dan rencana migrasi database tidak boleh berjalan bersamaan
   dengan pembangunan marketplace. Marketplace pertama dibangun di
   atas Supabase terkelola yang ada; migrasi database dinilai ulang
   nanti dari posisi yang lebih stabil.
4. **IMEI tetap unik secara global.** Unit fisik HP adalah barang
   berseri. Penjual mana pun tidak boleh mendaftarkan IMEI yang
   sudah tercatat, sama seperti aturan inventaris hari ini.
5. **Foto produk tidak ditimpa badge.** Informasi penjual dan status
   tampil di bawah foto sesuai aturan UI yang berlaku hari ini.

## Fase 0: keputusan dan validasi (sebelum kode apa pun)

- Model: marketplace terkurasi (penjual undangan, kategori HP
  baru/second dan aksesoris seperti etalase sekarang) direkomendasikan
  sebagai titik awal. Terbuka untuk umum adalah fase tersendiri.
- Bisnis: persentase komisi platform, siapa menanggung fee gateway dan
  ongkir, jadwal payout penjual (mis. setelah masa sanggah selesai),
  dan kebijakan retur khusus HP second termasuk garansi toko.
- Hukum: kebutuhan izin PMSE dan verifikasi Nomor Induk Berusaha
  (NIB) penjual mengikuti PP 80/2019 dan perkembangan regulasi
  perdagangan elektronik sesudahnya, kanal pengaduan konsumen, dan
  pemisahan peran platform dengan penjual. Ini wajib dikonfirmasi ke
  konsultan hukum, roadmap ini bukan nasihat hukum.
- Keuangan: pilih gateway berdasarkan split payment, sub-account
  penjual, disbursement, dan webhook yang bisa diverifikasi tanda
  tangannya. Rekonsiliasi harian adalah syarat, bukan fitur tambahan.
- Kriteria lanjut: ada jawaban tertulis untuk semua butir di bagian
  akhir dokumen ini. Tanpa itu Fase 1 tidak dimulai.

## Fase 1: fondasi kepemilikan (tenant) tanpa mengubah wajah situs

Perubahan data inti, dikerjakan sebagai migrasi bertahap dengan
default "milik toko At Cell sendiri" agar tidak ada baris yatim:

- Tabel `stores` (satu baris awal berisi toko At Cell), kolom
  `store_id` wajib terisi dengan default itu pada inventaris,
  transaksi, dan tiket yang ada.
- Peran penjual baru di `profiles` dengan relasi ke satu toko;
  staf platform lama melihat semua toko, penjual hanya melihat
  miliknya. Seluruh query portal wajib membawa predikat toko secara
  eksplisit, mengikuti pola filter kepemilikan pelanggan yang sudah
  ada pada snapshot portal.
- Model katalog tetap global (merek dan model tidak diduplikasi per
  penjual); kepemilikan melekat pada unit. Model baru bawaan penjual
  masuk antrean persetujuan katalog.
- Kriteria selesai: login penjual uji hanya melihat unit dan
  transaksinya sendiri, staf lama tidak berubah perilakunya, dan
  seluruh suite hijau termasuk pemeriksaan query tanpa predikat
  toko yang dijaga test baru.

## Fase 2: onboarding penjual dan listing

- Pendaftaran penjual dengan verifikasi bertahap: identitas,
  rekening atas nama sama dengan pemilik toko, dan bukti usaha
  (NIB bila diwajibkan jalur hukum terpilih). Dokumen verifikasi
  disimpan sebagai berkas privat dengan pola signed URL yang sama
  dengan foto servis.
- Dashboard penjual sebagai penyempitan portal yang ada: inventaris
  unit miliknya, harga, dan foto. Penjual tidak mendapat akses POS
  kasir platform pada fase ini.
- Alur persetujuan: listing/unit baru berstatus menunggu, admin
  platform menyetujui atau menolak dengan alasan, dan unit yang
  disetujui saja yang tampil di etalase publik.
- Kriteria selesai: satu penjual uji menyelesaikan onboarding sampai
  unitnya tampil, dan satu penolakan moderasi tercatat alasannya.

## Fase 3: keranjang, checkout, escrow, dan ongkir

- Keranjang pembeli dapat berisi unit dari banyak penjual. Saat
  checkout, pesanan dipecah menjadi sub-order per penjual sejak awal;
  tidak pernah ada satu pesanan yang mencampur penjual tanpa pecahan.
- Pembayaran lewat gateway marketplace: dana masuk ke penahanan
  gateway, komisi platform dan hak penjual tercatat di ledger
  double-entry milik kita (setiap jurnal berpasangan dan bisa
  direkonsiliasi), dan webhook pembayaran diverifikasi tanda tangan
  serta idempotent terhadap pengiriman ulang.
- Ongkir: mulai dengan tarif manual per penjual atau agregator
  (misalnya Biteship/RajaOngkir) hanya setelah alur uang stabil.
  Status pesanan minimum:
  `pending_payment`, `paid_held`, `processing`, `shipped`,
  `delivered`, `completed`, `disputed`, `refunded`, `settled`.
- Kriteria selesai: satu transaksi uji ujung ke ujung dengan dana
  tertahan, pecahan sub-order benar, dan ledger seimbang (total
  jurnal sama dengan total uang masuk dikurangi fee gateway).

## Fase 4: pemenuhan, sanggahan, dan settlement

- Penjual mengunggah resi, pembeli melacak dari halaman publik
  dengan pola pelacakan servis yang sudah ada, dan dana lepas ke
  penjual otomatis setelah masa sanggah atau konfirmasi penerimaan.
- Sanggahan membuka bukti kedua pihak (foto unit, video unboxing bila
  diminta), membekukan settlement item terkait, dan diselesaikan
  admin platform dengan hasil tertulis: lepas penuh, refund penuh,
  atau refund sebagian dengan jurnal penyesuaian.
- Payout terjadwal per penjual dengan laporan rekonsiliasi yang bisa
  diunduh penjual; kegagalan disbursement masuk antrean manusia,
  tidak pernah diam-diam.
- Kriteria selesai: satu sanggahan uji diselesaikan dengan dana yang
  bergerak benar ke pihak yang menang dan jejak audit lengkap.

## Fase 5: kepercayaan dan pertumbuhan

- Ulasan hanya untuk transaksi selesai, terikat sub-order, dan tidak
  dapat diedit penjual. Rating penjual dihitung dari transaksi
  selesai dan sanggahan yang kalah, bukan dari penilaian bebas.
- Otomatisasi notifikasi: callback stok masuk yang hari ini berupa
  tautan WhatsApp manual menjadi pesan otomatis (di sinilah bot
  WhatsApp Go bernilai, dengan nomor khusus dan risiko yang sudah
  dicatat terpisah), ditambah email transaksi.
- Search: Meilisearch baru dipertimbangkan saat jumlah listing
  melewati ribuan dan pencarian bawaan terbukti kurang.
- Analitik penjual sederhana di dashboardnya sendiri (terjual,
  sanggahan, waktu kirim) sebelum analitik platform apa pun.

## Fase 6: membuka pendaftaran penjual (opsional dan terakhir)

Hanya dibuka bila Fase 2 sampai 5 berjalan dengan antrean moderasi
dan sanggahan yang tertangani dalam SLA yang dinyatakan. Membuka
registrasi publik sebelum itu adalah membuka permukaan fraud tanpa
kapasitas pemeriksa, pola kegagalan yang sama dengan membuka toko
tanpa kasir.

## Yang sengaja tidak dibangun

- Escrow manual dengan rekening pribadi atau kas platform.
- Chat marketplace real-time; tautan WhatsApp yang ada dipakai dulu.
- Aplikasi mobile penjual native; dashboard web responsif cukup.
- Registrasi penjual publik dan listing otomatis tanpa moderasi.
- Migrasi database Supabase ke VPS sebagai bagian program ini.

## Keputusan owner yang membuka Fase 1

1. Kurasi undangan atau terbuka sejak awal (rekomendasi: kurasi)?
2. Kategori awal dan wilayah pengiriman pertama?
3. Persentase komisi dan siapa menanggung fee gateway serta ongkir?
4. Gateway escrow terpilih dan jadwal payout yang dijanjikan ke
   penjual?
5. Kebijakan retur dan garansi untuk HP second antar penjual?
6. Kesiapan legalitas usaha dan verifikasi NIB penjual?
7. Siapa moderator dan arbiter sanggahan pada bulan pertama, dan
   berapa jam per minggu yang disiapkan?
8. Apakah program ini mengalahkan antrean fondasi yang sudah
   tertulis (keputusan D1-D4/M, backup N7, fix N13) dalam urutan
   kerja, atau berjalan setelahnya?

Tanpa jawaban tertulis atas delapan hal ini, roadmap yang benar
adalah berhenti di dokumen ini.
