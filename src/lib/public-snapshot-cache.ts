import type { PublicSnapshot } from "./actions/public.ts";

/*
 * Cache snapshot publik singkat di memori proses server.
 *
 * Kenapa ada: sebelum ini setiap render halaman publik membaca empat query
 * database (pengaturan toko, etalase dari view, daftar produk, dan daftar
 * product_id yang pernah punya unit). Satu container melayani semua
 * pengunjung, jadi kunjungan yang datang bersamaan berebut pool yang sama,
 * dan halaman publik ikut lambat atau gagal saat pooler Supabase sedang
 * penuh.
 *
 * Kenapa 60 detik dan bukan lebih lama: snapshot ini adalah etalase yang
 * berubah saat staf menjual unit di POS, mendaftarkan unit baru, mengubah
 * harga, atau mengubah pengaturan toko. Jendela 60 detik adalah batas basi
 * yang disetujui untuk halaman publik. Mutasi portal memanggil
 * invalidatePublicSnapshotCache() supaya perubahan staf tidak perlu menunggu
 * kedaluwarsa.
 *
 * Stale-if-error: nilai terakhir TIDAK dibuang saat TTL lewat. Ia hanya
 * berhenti menjadi jawaban segar, dan boleh disajikan ulang oleh pemanggil
 * saat baca DB gagal sampai umur maksimum stale (5 menit sejak disimpan).
 * Tanpa itu, lewat TTL tepat saat pooler sakit berarti cliff ke empat
 * query DB yang sedang gagal itu juga.
 *
 * Kenapa Map memori proses, bukan cache() React dan bukan ISR: cache() React
 * hanya hidup dalam satu request, sedangkan ISR Next menuntut halaman
 * diprerender per rute. Cache proses di sini meniru sifat yang sudah
 * diasumsikan rate limiter in-memory di src/lib/rate-limit.ts: satu
 * container Coolify. Kalau replika ditambah, cache ini harus pindah ke
 * tempat bersama seperti rate limiter.
 *
 * Tipe PublicSnapshot diimpor sebagai type-only, jadi modul ini tidak menarik
 * berkas "use server" milik actions/public.ts saat ikut ke jalur lain.
 */

export const PUBLIC_SNAPSHOT_TTL_MS = 60_000;

/**
 * Umur maksimum snapshot terakhir yang boleh disajikan sebagai stale
 * (stale-if-error), dihitung sejak snapshot itu disimpan: TTL segar 60
 * detik ditambah jendela stale sampai total 5 menit. Jendela ini hanya
 * menolong halaman publik saat database sedang sakit; mutasi portal yang
 * berhasil mengubah etalase tetap menginvalidasi seluruh entri, jadi stale
 * tidak pernah menyajikan keadaan sebelum mutasi yang diketahui berhasil.
 * Kabel pemakaian stale ada di getPublicSnapshot (actions/public.ts) dan
 * hanya boleh dipakai saat baca DB gagal, bukan sebagai cache biasa.
 */
export const PUBLIC_SNAPSHOT_STALE_TTL_MS = 5 * 60_000;

/**
 * Versi cache. Menaik setiap invalidasi supaya pembacaan yang dimulai
 * sebelum mutasi tidak menulis hasil lamanya sebagai jawaban segar.
 */
let generasi = 0;

/** Versi cache saat ini, diambil pemanggil sebelum mulai membaca DB. */
export function getPublicSnapshotGeneration(): number {
  return generasi;
}

let entri:
  | {
      nilai: PublicSnapshot;
      disimpanPada: number;
      kedaluwarsaPada: number;
      /** Sekali kedaluwarsa teramati, entri tidak pernah segar lagi walau jam mundur. */
      kedaluwarsaTerdeteksi: boolean;
    }
  | undefined;

/** Snapshot terakhir yang masih segar, atau undefined kalau sudah kedaluwarsa. */
export function getCachedPublicSnapshot(
  sekarang: number = Date.now()
): PublicSnapshot | undefined {
  if (!entri) return undefined;
  if (entri.kedaluwarsaTerdeteksi || entri.kedaluwarsaPada <= sekarang) {
    entri.kedaluwarsaTerdeteksi = true;
    return undefined;
  }
  return entri.nilai;
}

/**
 * Snapshot terakhir untuk stale-if-error: tetap ada setelah TTL lewat,
 * tetapi hanya sampai umur maksimum stale. Kedaluwarsa tidak menghapus
 * nilai — hanya menandainya tidak segar — supaya kegagalan baca database
 * bisa menyajikan etalase terakhir yang cepat, bukan halaman kosong.
 */
export function getStalePublicSnapshot(
  sekarang: number = Date.now(),
  umurMaksStaleMs: number = PUBLIC_SNAPSHOT_STALE_TTL_MS
): PublicSnapshot | undefined {
  if (!entri) return undefined;
  const umur = sekarang - entri.disimpanPada;
  if (umur < 0 || umur > umurMaksStaleMs) return undefined;
  return entri.nilai;
}

/** Simpan snapshot sebagai jawaban etalase untuk jendela TTL berikutnya. */
export function putCachedPublicSnapshot(
  nilai: PublicSnapshot,
  sekarang: number = Date.now(),
  generasiBaca: number = generasi
): void {
  // Pembacaan yang dimulai sebelum mutasi portal bisa selesai sesudahnya.
  // Tanpa cek ini snapshot pra-mutasi dihidupkan lagi selama 60 detik.
  if (generasiBaca !== generasi) return;
  entri = {
    nilai,
    disimpanPada: sekarang,
    kedaluwarsaPada: sekarang + PUBLIC_SNAPSHOT_TTL_MS,
    kedaluwarsaTerdeteksi: false,
  };
}

/** Buang snapshot. Dipanggil mutasi portal yang mengubah etalase publik. */
export function invalidatePublicSnapshotCache(): void {
  generasi += 1;
  entri = undefined;
  entriGambar = undefined;
}

/*
 * Peta gambar produk mengikuti cache yang sama. getPublicImageUrls dulu
 * hanya ter-cache per request (React cache), jadi setiap render landing,
 * tentang, dan halaman 404 tetap membayar satu query registry gambar.
 * Registry berubah hanya lewat mutasi produk, yang sudah memanggil
 * invalidatePublicSnapshotCache() di actions produk, jadi membuang kedua
 * entri di fungsi yang sama menjaga keduanya tetap pada jendela segar
 * yang sama tanpa titik invalidasi baru.
 */
let entriGambar:
  | { nilai: Record<string, string>; kedaluwarsaPada: number }
  | undefined;

/** Peta gambar terakhir yang masih segar, atau undefined kalau kedaluwarsa. */
export function getCachedPublicImageUrls(
  sekarang: number = Date.now()
): Record<string, string> | undefined {
  if (!entriGambar) return undefined;
  if (entriGambar.kedaluwarsaPada <= sekarang) {
    entriGambar = undefined;
    return undefined;
  }
  return entriGambar.nilai;
}

/** Simpan peta gambar untuk jendela TTL yang sama dengan snapshot. */
export function putCachedPublicImageUrls(
  nilai: Record<string, string>,
  sekarang: number = Date.now(),
  generasiBaca: number = generasi
): void {
  if (generasiBaca !== generasi) return;
  entriGambar = { nilai, kedaluwarsaPada: sekarang + PUBLIC_SNAPSHOT_TTL_MS };
}
