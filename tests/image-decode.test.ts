import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { verifikasiPayloadGambar } from "../src/lib/actions/_image-decode.ts";

/*
 * uploadPhoto dulu hanya memeriksa magic-byte di awal berkas terhadap MIME
 * yang dideklarasikan klien. Header yang benar di depan payload terpotong
 * atau bukan gambar tetap lolos. Test ini mengunci verifikasi dekode penuh:
 * PNG/JPEG sah lolos, format yang dideklarasikan berbeda ditolak, payload
 * terpotong ditolak, dan teks biasa ditolak.
 */
async function gambarUji(format: "png" | "jpeg"): Promise<Buffer> {
  const mentah = await sharp({
    create: { width: 4, height: 3, channels: 3, background: { r: 180, g: 40, b: 40 } },
  })
    .toFormat(format)
    .toBuffer();
  return mentah;
}

test("PNG dan JPEG sah lolos dengan MIME yang cocok", async () => {
  assert.equal(await verifikasiPayloadGambar(await gambarUji("png"), "image/png"), true);
  assert.equal(await verifikasiPayloadGambar(await gambarUji("jpeg"), "image/jpeg"), true);
});

test("format berbeda dari deklarasi ditolak", async () => {
  const png = await gambarUji("png");
  assert.equal(await verifikasiPayloadGambar(png, "image/jpeg"), false);
  assert.equal(await verifikasiPayloadGambar(png, "image/webp"), false);
  assert.equal(await verifikasiPayloadGambar(png, "image/gif"), false);
});

test("payload terpotong di tengah ditolak", async () => {
  const png = await gambarUji("png");
  const terpotong = png.subarray(0, Math.floor(png.length / 2));
  assert.equal(await verifikasiPayloadGambar(terpotong, "image/png"), false);
});

test("teks biasa dengan magic byte palsu tidak lolos dekode", async () => {
  const palsu = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  assert.equal(await verifikasiPayloadGambar(palsu, "image/jpeg"), false);
});
