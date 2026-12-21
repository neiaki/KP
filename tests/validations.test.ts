import test from "node:test";
import assert from "node:assert/strict";
import {
  REPAIR_FLOW,
  createTicketSchema,
  customerCreateSchema,
  imeiSchema,
  isAllowedTransition,
  phoneSchema,
  posSaleSchema,
  registerUnitsSchema,
  ticketCodeSchema,
  productUpdateSchema,
  storeSettingsUpdateSchema,
} from "../src/lib/validations.ts";

test("IMEI hanya menerima tepat 15 digit angka", () => {
  assert.equal(imeiSchema.safeParse("123456789012345").success, true);
  assert.equal(imeiSchema.safeParse("12345678901234").success, false);
  assert.equal(imeiSchema.safeParse("1234567890123456").success, false);
  assert.equal(imeiSchema.safeParse("12345678901234A").success, false);
});

test("nomor telepon dihitung dari digit, bukan panjang karakter mentah", () => {
  assert.equal(phoneSchema.safeParse("081234567890").success, true);
  assert.equal(phoneSchema.safeParse("+62 812-3456-7890").success, true);
  assert.equal(phoneSchema.safeParse("(021) 555-1234").success, true);
  // Tanda baca saja dulu lolos .min(9) lalu dinormalkan menjadi kosong.
  assert.equal(phoneSchema.safeParse("---------").success, false);
  assert.equal(phoneSchema.safeParse("   ").success, false);
  assert.equal(phoneSchema.safeParse("12345678").success, false);
  assert.equal(phoneSchema.safeParse("1234567890123456").success, false);
});

test("akun pelanggan buatan staf tidak meminta email", () => {
  const tanpaEmail = customerCreateSchema.safeParse({
    fullName: "Ega",
    username: "ega",
    password: "rahasia123",
    phoneNumber: "081200000001",
  });
  assert.equal(tanpaEmail.success, true);
  assert.equal(
    customerCreateSchema.safeParse({
      fullName: "Ega",
      username: "ega",
      password: "rahasia123",
      phoneNumber: "---------",
    }).success,
    false
  );
  // Username ini sah menurut aturan umum, tetapi bukan bagian lokal email yang
  // sah untuk email sintetis Supabase Auth.
  for (const username of [".ega", "ega.", "eg..a"]) {
    assert.equal(
      customerCreateSchema.safeParse({
        fullName: "Ega",
        username,
        password: "rahasia123",
        phoneNumber: "081200000001",
      }).success,
      false,
      `username ${username} harus ditolak`
    );
  }
});

test("batch IMEI menolak duplikasi di dalam input", () => {
  const result = registerUnitsSchema.safeParse({
    productId: 1,
    condition: "new",
    purchaseCost: 1000000,
    sellingPrice: 1200000,
    imeis: ["123456789012345", "123456789012345"],
  });
  assert.equal(result.success, false);
});

test("POS menerima trade-in IMEI valid dan menolak IMEI invalid", () => {
  const base = {
    unitId: 1,
    customerName: "Pelanggan Test",
    customerPhone: "081234567890",
    paymentMethod: "qris" as const,
    warrantyDurationMonths: 3,
  };
  const valid = posSaleSchema.safeParse({
    ...base,
    tradeIn: {
      originalBrandModel: "Xiaomi Redmi Note 8",
      imei: "123456789012345",
      gradingDetails: { screen: "good" },
      offeredPrice: 500000,
      photoUrls: [],
    },
  });
  assert.equal(valid.success, true);

  const invalid = posSaleSchema.safeParse({
    ...base,
    tradeIn: {
      originalBrandModel: "Xiaomi Redmi Note 8",
      imei: "1234",
      gradingDetails: {},
      offeredPrice: 500000,
      photoUrls: [],
    },
  });
  assert.equal(invalid.success, false);
});

test("schema update tidak mengaktifkan default create", () => {
  const product = productUpdateSchema.safeParse({ specs: "RAM 8GB" });
  assert.equal(product.success, true);
  if (product.success) {
    assert.deepEqual(product.data, { specs: "RAM 8GB" });
  }

  const settings = storeSettingsUpdateSchema.safeParse({ phone_number: "081234567890" });
  assert.equal(settings.success, true);
  if (settings.success) {
    assert.deepEqual(settings.data, { phone_number: "081234567890" });
  }
});

test("kode tiket dan transisi workflow mengikuti aturan operasional", () => {
  assert.equal(ticketCodeSchema.safeParse("SRV-20260925-0001").success, true);
  assert.equal(ticketCodeSchema.safeParse("SRV-2026-0001").success, false);
  assert.equal(isAllowedTransition("received", "diagnosing"), true);
  assert.equal(isAllowedTransition("received", "completed"), false);
  assert.equal(REPAIR_FLOW.completed.includes("picked_up"), true);
});

/**
 * Referensi foto dijaga karena bentuk nilainya berubah. Dua bucket foto
 * pelanggan sengaja privat, jadi yang disimpan ke photo_urls adalah path
 * Storage, bukan URL. Sebelumnya photoUrls hanya menerima URL penuh, jadi begitu
 * pemakai mulai menyimpan path, setiap foto yang sudah tersimpan ditolak begitu
 * tiket diperbarui dari meja kerja.
 *
 * Sebaliknya, baris lama yang terlanjur menyimpan URL dan mode mock lokal
 * masih harus diterima, jadi kedua bentuknya dibolehkan.
 */
const DASAR_TIKET = {
  customerName: "Budi Santoso",
  customerPhone: "081234567890",
  deviceModel: "iPhone 13 Pro",
  issueNotes: "Layar retak setelah jatuh",
};

function cekFoto(foto: string) {
  return createTicketSchema.safeParse({ ...DASAR_TIKET, photoUrls: [foto] }).success;
}

test("photoUrls menerima path Storage dan URL", () => {
  // Path Storage adalah bentuk yang dipakai sejak bucket jadi privat.
  assert.equal(cekFoto("a1b2c3d4-uuid/foto.jpg"), true, "path Storage harus diterima");
  // URL penuh tetap diterima supaya data lama dan mode mock tidak ikut rusak.
  assert.equal(cekFoto("https://contoh.supabase.co/storage/v1/object/public/x.jpg"), true);
  assert.equal(cekFoto("/products/iphone-15-pro-1.jpg"), true, "path aset lokal harus diterima");
});

test("photoUrls menolak path yang keluar dari folder sendiri", () => {
  // Dua titik berurutan lolos uji karakter, tapi maknanya keluar dari folder
  // staf yang jadi prefix saat upload. Kunci Storage semacam ini tak boleh
  // tersimpan, karena satu staf bisa menimpa folder staf lain.
  assert.equal(cekFoto("../rahasia/foto.jpg"), false, "naik satu tingkat harus ditolak");
  assert.equal(cekFoto("a/b/../../../x.jpg"), false, "naik beberapa tingkat harus ditolak");
});

test("photoUrls menolak nilai kosong, karakter aneh, dan kelebihan jumlah", () => {
  assert.equal(cekFoto(""), false);
  assert.equal(cekFoto("   "), false, "spasi saja dianggap kosong");
  assert.equal(cekFoto("javascript:alert(1)"), false, "skema lain bukan URL yang sah");
  assert.equal(cekFoto("foto tanpa.jpg spasi"), false, "spasi di tengah path tidak sah");
  assert.equal(
    createTicketSchema.safeParse({
      ...DASAR_TIKET,
      photoUrls: Array.from({ length: 11 }, (_, i) => `a/foto-${i}.jpg`),
    }).success,
    false,
    "lebih dari sepuluh foto harus ditolak"
  );
});

test("photoUrls bawaan tetap daftar kosong", () => {
  const hasil = createTicketSchema.parse(DASAR_TIKET);
  assert.deepEqual(
    hasil.photoUrls,
    [],
    "tanpa photoUrls harus jadi daftar kosong, bukan undefined"
  );
});

test("teks staf dan admin punya batas panjang longgar", () => {
  // Nilai tepat di batas dan bentuk yang dipakai form saat ini tetap sah;
  // yang ditolak hanya teks jauh di luar kisaran itu.
  assert.equal(
    productUpdateSchema.safeParse({ brand: "a".repeat(100) }).success,
    true,
    "merek tepat 100 karakter masih sah"
  );
  assert.equal(productUpdateSchema.safeParse({ brand: "a".repeat(101) }).success, false);
  assert.equal(productUpdateSchema.safeParse({ specs: "a".repeat(2001) }).success, false);

  assert.equal(
    createTicketSchema.safeParse({ ...DASAR_TIKET, customerName: "a".repeat(101) }).success,
    false,
    "nama pelanggan di atas 100 karakter harus ditolak"
  );
  assert.equal(
    createTicketSchema.safeParse({ ...DASAR_TIKET, deviceModel: "a".repeat(101) }).success,
    false
  );
  assert.equal(
    createTicketSchema.safeParse({ ...DASAR_TIKET, issueNotes: "a".repeat(2001) }).success,
    false,
    "keluhan di atas 2000 karakter harus ditolak"
  );
  assert.equal(
    createTicketSchema.safeParse({ ...DASAR_TIKET, issueNotes: "a".repeat(2000) }).success,
    true,
    "keluhan tepat 2000 karakter masih sah"
  );

  const dasarPos = {
    unitId: 1,
    customerName: "Pelanggan Uji",
    customerPhone: "081234567890",
    paymentMethod: "qris" as const,
  };
  const tradeInDasar = {
    originalBrandModel: "Xiaomi Redmi Note 8",
    imei: "123456789012345",
    offeredPrice: 500000,
    photoUrls: [] as string[],
  };
  const grading51: Record<string, string> = {};
  for (let i = 0; i < 51; i += 1) grading51[`k${i}`] = "baik";
  assert.equal(
    posSaleSchema.safeParse({
      ...dasarPos,
      tradeIn: { ...tradeInDasar, gradingDetails: grading51 },
    }).success,
    false,
    "gradingDetails di atas 50 entri harus ditolak"
  );
  assert.equal(
    posSaleSchema.safeParse({
      ...dasarPos,
      tradeIn: { ...tradeInDasar, gradingDetails: { screen: "a".repeat(2001) } },
    }).success,
    false,
    "nilai string gradingDetails di atas 2000 karakter harus ditolak"
  );

  assert.equal(
    storeSettingsUpdateSchema.safeParse({ description_id: "a".repeat(1001) }).success,
    false,
    "deskripsi toko di atas 1000 karakter harus ditolak"
  );
  assert.equal(
    storeSettingsUpdateSchema.safeParse({ address: "a".repeat(501) }).success,
    false,
    "alamat toko di atas 500 karakter harus ditolak"
  );
  const jam21: Record<string, string> = {};
  for (let i = 0; i < 21; i += 1) jam21[`k${i}`] = "09:00 - 21:00 WIB";
  assert.equal(
    storeSettingsUpdateSchema.safeParse({ opening_hours: jam21 }).success,
    false,
    "opening_hours di atas 20 entri harus ditolak"
  );
  assert.equal(
    storeSettingsUpdateSchema.safeParse({
      opening_hours: { monday_friday: "a".repeat(201) },
    }).success,
    false,
    "nilai opening_hours di atas 200 karakter harus ditolak"
  );
  assert.equal(
    storeSettingsUpdateSchema.safeParse({
      opening_hours: { monday_friday: "09:00 - 21:00 WIB" },
    }).success,
    true,
    "bentuk opening_hours yang dipakai settings tetap sah"
  );
});
