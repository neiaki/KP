import test from "node:test";
import assert from "node:assert/strict";
import {
  canAccessPortalPath,
  defaultPortalPath,
  isAuthSessionMissingError,
  isPortalLoginPath,
  normalizePathname,
  resolveEffectivePortalPath,
} from "../src/lib/access.ts";

test("route guard membatasi modul portal berdasarkan role", () => {
  assert.equal(canAccessPortalPath("/portal/dashboard", "admin"), true);
  assert.equal(canAccessPortalPath("/portal/dashboard", "sales"), false);
  assert.equal(canAccessPortalPath("/portal/pos", "sales"), true);
  assert.equal(canAccessPortalPath("/portal/inventory", "technician"), false);
  assert.equal(canAccessPortalPath("/portal/service", "technician"), true);
  assert.equal(canAccessPortalPath("/portal/settings", "sales"), false);
  assert.equal(canAccessPortalPath("/portal/customers", "admin"), true);
  assert.equal(canAccessPortalPath("/portal/customers", "sales"), true);
  assert.equal(canAccessPortalPath("/portal/customers", "technician"), false);
  assert.equal(canAccessPortalPath("/portal/customers", "customer"), false);
  assert.equal(canAccessPortalPath("/portal/account", "customer"), true);
  assert.equal(canAccessPortalPath("/portal/listing", "admin"), true);
  assert.equal(canAccessPortalPath("/portal/listing", "sales"), true);
  assert.equal(canAccessPortalPath("/portal/listing", "technician"), false);
  assert.equal(canAccessPortalPath("/portal/listing", "customer"), false);
});

test("prefix portal wajib persis segmen, bukan awalan nama modul lain", () => {
  // "/portal/accountXYZ" bukan subpath account: tanpa cek segmen, pelanggan
  // lolos sebagai account hanya karena namanya diawali "account". Path yang
  // bukan segmen modul mana pun jatuh ke fallback admin-only.
  assert.equal(canAccessPortalPath("/portal/accountXYZ", "customer"), false);
  assert.equal(canAccessPortalPath("/portal/accountXYZ", "admin"), true);
  assert.equal(canAccessPortalPath("/portal/serviceXYZ", "technician"), false);
  assert.equal(canAccessPortalPath("/portal/posXYZ", "sales"), false);
  assert.equal(canAccessPortalPath("/portal/dashboardXYZ", "sales"), false);
  // Subpath asli tetap terbuka sesuai peran modulnya.
  assert.equal(canAccessPortalPath("/portal/account/", "customer"), true);
  assert.equal(canAccessPortalPath("/portal/service/new", "technician"), true);
  assert.equal(canAccessPortalPath("/portal/service/new", "customer"), false);
});

test("redirect fallback role mengarah ke modul default yang benar", () => {
  assert.equal(defaultPortalPath("admin"), "/portal/dashboard");
  assert.equal(defaultPortalPath("sales"), "/portal/pos");
  assert.equal(defaultPortalPath("technician"), "/portal/service");
  assert.equal(defaultPortalPath("customer"), "/portal/account");
});

test("proxy menormalkan path subdomain login sebelum guard", () => {
  assert.equal(resolveEffectivePortalPath("/dashboard", true), "/portal/dashboard");
  assert.equal(resolveEffectivePortalPath("/en/login", true), "/en/login");
  assert.equal(resolveEffectivePortalPath("/portal/login", true), "/id/login");
  assert.equal(resolveEffectivePortalPath("/id/catalog", true), "/id/catalog");
  assert.equal(resolveEffectivePortalPath("/id/catalog", false), "/id/catalog");
  assert.equal(isPortalLoginPath("/en/login"), true);
  assert.equal(isPortalLoginPath("/portal/dashboard"), false);
  assert.equal(isAuthSessionMissingError({ name: "AuthSessionMissingError" }), true);
  assert.equal(isAuthSessionMissingError({ name: "FetchError" }), false);
  assert.equal(isAuthSessionMissingError(undefined), true);
});
test("normalizePathname menyamakan tafsir guard dengan router untuk path ter-encode", () => {
  // Bentuk bypass yang menjadi temuan: segmen ter-encode yang oleh router
  // di-decode menjadi rute portal, tetapi oleh cek prefix mentah dibaca
  // sebagai path publik.
  assert.equal(normalizePathname("/%70ortal/dashboard"), "/portal/dashboard");
  assert.equal(normalizePathname("/portal%2fdashboard"), "/portal/dashboard");
  assert.equal(normalizePathname("//portal//dashboard"), "/portal/dashboard");
  assert.equal(normalizePathname("/x/../portal/dashboard"), "/portal/dashboard");
  assert.equal(normalizePathname("/portal/./dashboard"), "/portal/dashboard");
  assert.equal(normalizePathname("/portal%5cdashboard"), "/portal/dashboard");
  // Path biasa dan root tidak berubah.
  assert.equal(normalizePathname("/portal/dashboard"), "/portal/dashboard");
  assert.equal(normalizePathname("/"), "/");
  assert.equal(normalizePathname("/id/catalog"), "/id/catalog");
  // Escape rusak dibiarkan: tidak cocok sebagai segmen statis di router
  // maupun di guard.
  assert.equal(normalizePathname("/portal/%zz"), "/portal/%zz");
  // Setelah normalisasi, guard sesi/role benar-benar melihat /portal.
  assert.equal(normalizePathname("/%70ortal/dashboard").startsWith("/portal"), true);
});
