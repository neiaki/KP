/*
 * Satu-satunya contoh kode tiket di seluruh situs.
 *
 * Nilai ini dulu ditulis ulang di tujuh tempat dan tidak semuanya sama: kolom
 * validasi memakai 20260913 sementara placeholder di halaman lacak, landing
 * page, dan widget live chat memakai 20260912. Pelanggan yang salah ketik
 * diarahkan ke kode SRV-YYYYMMDD-XXXXXXXX, lalu diklik "Cek nota", lalu diberi
 * pesan yang menyodorkan contoh berbeda dari yang tadi dia baca. Formatnya
 * sama, jadi kesalahannya tidak kelihatan sampai kode itu ditolak.
 *
 * Kode ini bukan contoh karangan. Migrasi 20260927170000 membuatkannya sebagai
 * tiket demo sungguhan yang sudah berjalan sampai status testing, jadi siapa
 * pun yang mengikutinya mendapat halaman lacak yang benar-benar berfungsi.
 *
 * Modul daun tanpa import apa pun, sengaja dipisah dari validations.ts:
 * konstanta string ini dipakai komponen client publik (navbar lewat
 * translations, form lacak, widget chat), dan validations.ts menarik Zod
 * beserta seluruh skema server ke bundle semua halaman bila konstanta ini
 * tinggal di sana. validations.ts mengimpor ulang dan mengexport nama yang
 * sama, jadi pengimpor server dan test tidak perlu berubah.
 */
export const TICKET_CODE_EXAMPLE = "SRV-20260912-7K4M2QX9";
