import test from "node:test";
import assert from "node:assert/strict";
import { verifyTurnstileToken } from "../src/lib/turnstile.ts";

/*
 * Penjaga perilaku pemeriksa manusia: tanpa secret ia melewati semua
 * (demo lokal), dengan secret ia menolak token kosong, kegagalan
 * Siteverify, dan respons tak berbentuk tanpa membocorkan detailnya.
 */

const SECRET_KEY = "TURNSTILE_SECRET_KEY";

function fetcherPalsu(hasil: unknown, status = 200) {
  return async () =>
    new Response(JSON.stringify(hasil), {
      status,
      headers: { "content-type": "application/json" },
    });
}

test("tanpa secret verifikasi dilewati apa pun tokennya", async () => {
  const sebelumnya = process.env[SECRET_KEY];
  delete process.env[SECRET_KEY];
  try {
    assert.deepEqual(await verifyTurnstileToken(undefined), { ok: true, skipped: true });
    assert.deepEqual(await verifyTurnstileToken("apa-saja"), { ok: true, skipped: true });
  } finally {
    if (sebelumnya !== undefined) process.env[SECRET_KEY] = sebelumnya;
  }
});

test("dengan secret token kosong langsung ditolak tanpa request", async () => {
  const sebelumnya = process.env[SECRET_KEY];
  process.env[SECRET_KEY] = "secret-uji";
  let terpanggil = false;
  try {
    const hasil = await verifyTurnstileToken("", undefined, (async () => {
      terpanggil = true;
      throw new Error("tidak boleh dipanggil");
    }) as typeof fetch);
    assert.equal(hasil.ok, false);
    assert.equal(terpanggil, false);
  } finally {
    if (sebelumnya === undefined) delete process.env[SECRET_KEY];
    else process.env[SECRET_KEY] = sebelumnya;
  }
});

test("Siteverify sukses diterima dan kegagalan ditolak generik", async () => {
  const sebelumnya = process.env[SECRET_KEY];
  process.env[SECRET_KEY] = "secret-uji";
  try {
    const ok = await verifyTurnstileToken("token-valid", "203.0.113.7", fetcherPalsu({ success: true }) as typeof fetch);
    assert.deepEqual(ok, { ok: true, skipped: false });

    const gagal = await verifyTurnstileToken("token-tidak-valid", undefined, fetcherPalsu({ success: false }) as typeof fetch);
    assert.equal(gagal.ok, false);

    const rusak = await verifyTurnstileToken("token", undefined, fetcherPalsu({ tanpa: "success" }) as typeof fetch);
    assert.equal(rusak.ok, false);

    const httpSalah = await verifyTurnstileToken("token", undefined, fetcherPalsu({ success: true }, 500) as typeof fetch);
    assert.equal(httpSalah.ok, false);
  } finally {
    if (sebelumnya === undefined) delete process.env[SECRET_KEY];
    else process.env[SECRET_KEY] = sebelumnya;
  }
});

test("jaringan Siteverify mati menghasilkan penolakan, bukan exception", async () => {
  const sebelumnya = process.env[SECRET_KEY];
  process.env[SECRET_KEY] = "secret-uji";
  try {
    const fetcherMati = (async () => {
      throw new Error("jaringan mati");
    }) as typeof fetch;
    const hasil = await verifyTurnstileToken("token", undefined, fetcherMati);
    assert.equal(hasil.ok, false);
    if (!hasil.ok) assert.match(hasil.error, /Verifikasi manusia gagal/);
  } finally {
    if (sebelumnya === undefined) delete process.env[SECRET_KEY];
    else process.env[SECRET_KEY] = sebelumnya;
  }
});
