import {
  getPublicSnapshot,
  type PublicSnapshot,
} from "@/lib/actions/public";
import {
  initialInventoryUnits,
  initialProducts,
  initialStoreSettings,
} from "@/lib/mock-data";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { StoreSettings } from "@/types";

/*
 * Snapshot publik untuk Server Component halaman info.
 *
 * Halaman kontak, tentang, dan layanan pelanggan hanya menampilkan
 * pengaturan toko dan angka dari etalase. Mereka dulu membaca keduanya
 * dari store client lewat
 * "use client", yang mengirim seluruh teks halaman sebagai JavaScript.
 * Sekarang page server mengambil snapshot yang sama dengan yang dipakai
 * layout publik (dan sekarang di-cache 60 detik di proses server), lalu
 * meneruskannya sebagai prop.
 *
 * Cadangan saat snapshot gagal mengikuti mode yang sama dengan store:
 * mode live menampilkan bentuk kosong yang jujur, mode demo memakai data
 * contoh awal. Perbedaan dari jalur client lama: halaman server tidak
 * mengisi ulang dirinya dari browser. Di mode live itu berarti halaman
 * info menampilkan pengaturan terakhir yang terbaca sampai navigasi
 * berikutnya, persis jendela basi cache 60 detik yang sudah diterima
 * etalase. Di mode demo, perubahan pengaturan, produk, dan unit di
 * localStorage tidak lagi tercermin di halaman-halaman server ini sampai
 * data awalnya yang tampil. Akibatnya beranda demo bisa tidak sinkron
 * dengan katalog demo setelah portal demo diubah di browser yang sama;
 * demo tetap berfungsi penuh di katalog dan portal yang membaca store
 * client.
 */

const EMPTY_STORE_SETTINGS: StoreSettings = {
  id: 1,
  store_name: "",
  description_id: "",
  description_en: "",
  address: "",
  latitude: 0,
  longitude: 0,
  phone_number: "",
  maps_url: "",
  whatsapp_number: "",
  social_facebook: "",
  social_instagram: "",
  social_x: "",
  social_tiktok: "",
  opening_hours: {
    monday_friday: "",
    saturday_sunday: "",
  },
  updated_at: "",
};

type SnapshotResult = Awaited<ReturnType<typeof getPublicSnapshot>>;

/*
 * Cadangan dari hasil snapshot yang sudah pernah diambil pemanggil. Layout
 * publik memakai ini supaya jalur gagal tidak membayar percobaan snapshot
 * kedua penuh hanya untuk mengisi footer.
 */
export function resolvePublicSnapshotFallback(
  result: SnapshotResult | null
): PublicSnapshot {
  if (result?.ok) return result.data;

  const live =
    process.env.NODE_ENV === "production" || isSupabaseConfigured();
  if (live) {
    return {
      storeSettings: EMPTY_STORE_SETTINGS,
      products: [],
      inventoryUnits: [],
    };
  }
  return {
    storeSettings: initialStoreSettings,
    products: initialProducts,
    inventoryUnits: initialInventoryUnits,
  };
}

export async function getServerPublicSnapshot(): Promise<PublicSnapshot> {
  const result = await getPublicSnapshot().catch(() => null);
  return resolvePublicSnapshotFallback(result);
}
