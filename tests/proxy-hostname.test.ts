import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/*
 * Hostname di src/proxy.ts harus berasal dari URL terparse
 * (request.nextUrl.hostname), bukan header Host yang dipotong manual.
 *
 * Memotong Host di titik dua pertama memberi "[" untuk host IPv6
 * berkurung seperti [::1]:3000, sehingga loopback IPv6 tidak pernah
 * cocok dengan daftar host terpercaya dan redirect absolut jatuh ke
 * origin kanonik. nextUrl.hostname mengikuti Host/x-forwarded-host yang
 * ditulis proxy depan (kasus N9), jadi tafsir hostname dan origin yang
 * dipakai cabang terpercaya tetap sama seperti sebelumnya untuk Host
 * biasa, subdomain login./portal., dan .vercel.app.
 */

const isiProxy = await readFile(new URL("../src/proxy.ts", import.meta.url), "utf8");

test("proxy memakai hostname terparse dari nextUrl, bukan potongan header Host", () => {
  assert.match(
    isiProxy,
    /const hostname = request\.nextUrl\.hostname\.toLowerCase\(\);/,
    "hostname proxy harus dari request.nextUrl.hostname"
  );
  assert.doesNotMatch(
    isiProxy,
    /\.split\(":"\)\[0\]/,
    "header Host tidak boleh dipotong manual di titik dua pertama"
  );
});

test("parser URL memberi hostname IPv6 berkurung utuh, bukan \"[\"", () => {
  // Nilai yang benar-benar dilihat proxy setelah perbaikan: URL parser
  // menyimpan host IPv6 lengkap dengan kurungnya, port terpisah.
  assert.equal(new URL("http://[::1]:3000/id").hostname, "[::1]");
  assert.equal(new URL("http://[::1]/id").hostname, "[::1]");
  // Host biasa tidak berubah: port dibuang, huruf kecil dipertahankan.
  assert.equal(new URL("http://localhost:3000/id").hostname, "localhost");
  assert.equal(new URL("http://LOCALHOST:3000/id").hostname, "localhost");
  assert.equal(new URL("https://login.atcell.my.id/id").hostname, "login.atcell.my.id");
});

test("host terpercaya mencakup IPv6 bracket, localhost, dan subdomain atcell", () => {
  assert.match(isiProxy, /hostname === "localhost"/);
  assert.match(isiProxy, /hostname === "\[::1\]"/, "loopback IPv6 terparse harus terpercaya");
  assert.match(isiProxy, /hostname === "::1"/);
  assert.match(isiProxy, /hostname === "atcell\.my\.id"/);
  assert.match(isiProxy, /hostname\.endsWith\("\.atcell\.my\.id"\)/);
  assert.match(isiProxy, /hostname\.endsWith\("\.vercel\.app"\)/);
});

test("semantik N9 tidak berubah: subdomain login/portal dan fallback SITE_URL", () => {
  assert.match(isiProxy, /hostname\.startsWith\("login\."\)/);
  assert.match(isiProxy, /hostname\.startsWith\("portal\."\)/);
  // Host di luar daftar tetap jatuh ke origin kanonik dari env operator,
  // bukan origin yang dibangun dari Host permintaan.
  assert.match(isiProxy, /process\.env\.SITE_URL/);
  assert.match(
    isiProxy,
    /const canonicalOrigin = hostTerpercaya\s*\n\s*\? request\.nextUrl\.origin\s*\n\s*: originKanonik;/,
    "cabang terpercaya dan fallback kanonik harus tetap seperti semula"
  );
});
