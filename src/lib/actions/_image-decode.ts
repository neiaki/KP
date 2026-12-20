// Verifikasi payload gambar untuk uploadPhoto (modul biasa tanpa
// "use server", supaya bisa diimpor test node langsung dan tidak diekspos
// sebagai Server Action; pola yang sama dengan _mappers.ts).
import sharp from "sharp";

/**
 * Batas piksel input untuk dekode verifikasi. Tanpa batas ini, PNG kecil
 * yang mendeklarasikan dimensi raksasa bisa memaksa alokasi raw buffer
 * ratusan MB dari berkas 5 MB. 40 MP jauh di atas foto kamera ponsel
 * realistis pada batas ukuran unggah saat ini.
 */
const MAKS_PIKSEL = 40_000_000;

/**
 * Signature magic-byte hanya membuktikan beberapa byte pertama. Fungsi ini
 * membuktikan payload BENAR-BENAR terdekode penuh sebagai gambar dengan
 * format yang dideklarasikan pemanggil: metadata harus cocok formatnya,
 * lalu dekode raw memaksa pembacaan frame penuh sehingga payload terpotong
 * atau rusak di tengah ditolak. Bytes asli tidak diubah; ini verifikasi,
 * bukan transcode.
 */
export async function verifikasiPayloadGambar(
  bytes: Uint8Array,
  contentType: string
): Promise<boolean> {
  try {
    const meta = await sharp(bytes, { limitInputPixels: MAKS_PIKSEL }).metadata();
    const cocok =
      contentType === "image/jpeg"
        ? meta.format === "jpeg"
        : contentType === "image/png"
          ? meta.format === "png"
          : contentType === "image/webp"
            ? meta.format === "webp"
            : false;
    if (!cocok) return false;
    await sharp(bytes, { limitInputPixels: MAKS_PIKSEL }).raw().toBuffer();
    return true;
  } catch {
    return false;
  }
}
