import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSessionHeartbeat,
  isSessionSupersededBy,
  sessionTabId,
  SESSION_HEARTBEAT_KEY,
} from "../src/lib/session-tab.ts";

/*
 * Satu browser menyimpan satu cookie sesi, jadi login di tab lain mengganti
 * sesi semua tab. Test ini menjaga keputusan kecilnya: kapan tab yang sedang
 * terbuka harus dinyatakan sudah digantikan. Tanpa penjaga ini regresinya
 * senyap, tampil sebagai role yang berubah sendiri setelah refresh.
 */

test("heartbeat valid terurai apa adanya", () => {
  const raw = JSON.stringify({
    tabId: "tab-b",
    profileId: "user-sales",
    role: "sales",
    savedAt: 123,
  });
  assert.deepEqual(parseSessionHeartbeat(raw), {
    tabId: "tab-b",
    profileId: "user-sales",
    role: "sales",
    savedAt: 123,
  });
  assert.equal(SESSION_HEARTBEAT_KEY, "atcell-session-heartbeat");
});

test("id tab stabil selama dokumen yang sama hidup", () => {
  const pertama = sessionTabId();
  assert.ok(pertama.length > 0);
  assert.equal(sessionTabId(), pertama);
});

test("heartbeat rusak atau tidak lengkap ditolak", () => {
  assert.equal(parseSessionHeartbeat(null), null);
  assert.equal(parseSessionHeartbeat(""), null);
  assert.equal(parseSessionHeartbeat("bukan json"), null);
  assert.equal(parseSessionHeartbeat(JSON.stringify({ tabId: "x" })), null);
  assert.equal(
    parseSessionHeartbeat(
      JSON.stringify({ tabId: "x", profileId: "y", role: "admin", savedAt: "123" }),
    ),
    null,
  );
  assert.equal(
    parseSessionHeartbeat(
      JSON.stringify({ tabId: "", profileId: "y", role: "admin", savedAt: 1 }),
    ),
    null,
  );
});

test("heartbeat dari tab lain dengan profil berbeda menandai sesi digantikan", () => {
  const heartbeat = {
    tabId: "tab-b",
    profileId: "user-sales",
    role: "sales",
    savedAt: 1,
  };
  assert.equal(isSessionSupersededBy("user-admin", "tab-a", heartbeat), true);
});

test("heartbeat diri sendiri dan profil yang sama tidak menandai apa pun", () => {
  const heartbeat = {
    tabId: "tab-b",
    profileId: "user-sales",
    role: "sales",
    savedAt: 1,
  };
  // Tab penulisnya sendiri: bukan pergantian.
  assert.equal(isSessionSupersededBy("user-admin", "tab-b", heartbeat), false);
  // Tab lain yang membaca cookie yang sama: bukan pergantian.
  assert.equal(isSessionSupersededBy("user-sales", "tab-a", heartbeat), false);
  // Belum ada identitas yang diterapkan, atau heartbeat tidak terbaca.
  assert.equal(isSessionSupersededBy(null, "tab-a", heartbeat), false);
  assert.equal(isSessionSupersededBy("user-admin", "tab-a", null), false);
});
