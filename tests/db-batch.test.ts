import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

/*
 * Sifat dbBatch di src/db/client.ts saat pool dipatok satu koneksi.
 *
 * Jalur ini tidak dipakai pada konfigurasi bawaan (POOL_MAX 12), tapi tetap
 * diuji karena DB_POOL_MAX=1 adalah cara orang menekan jumlah koneksi, dan
 * pool postgres.js dengan max 1 tidak bisa menguras antrean. dbBatch
 *usercontent membuat jalur itu tidak pernah menyangkutkan instance.
 *
 * Env dipasang sebelum impor karena client.ts membaca DB_POOL_MAX saat modul
 * dimuat. node --test memproses tiap berkas di proses sendiri, jadi env di sini
 * tidak bocor ke test lain.
 */
process.env.DB_POOL_MAX = "1";
process.env.DB_BATCH_QUEUE_WAIT_MS = "100";
delete process.env.VERCEL;

const clientUrl = new URL("../src/db/client.ts", import.meta.url);
const { dbBatch, POOL_EFEKTIF, dbBatchStep, DB_BATCH_STEP_TIMEOUT_MS, DB_BATCH_QUEUE_WAIT_MS, getPoolStats } =
  await import(clientUrl.href);

test("satu koneksi membuat dbBatch berjalan berurutan", async () => {
  assert.equal(POOL_EFEKTIF, 1, "test ini memakai DB_POOL_MAX=1");

  let sedang = 0;
  let puncak = 0;
  const langkah = [1, 2, 3, 4].map((n) => async () => {
    sedang++;
    puncak = Math.max(puncak, sedang);
    await new Promise((selesai) => setTimeout(selesai, 10));
    sedang--;
    return n;
  });

  const hasil = await dbBatch(langkah);

  assert.equal(puncak, 1, `dbBatch menjalankan ${puncak} langkah sekaligus pada pool satu koneksi`);
  assert.deepEqual(hasil, [1, 2, 3, 4], "hasil harus urut sesuai langkah");
});

test("dua batch bersamaan tidak saling menimpa", async () => {
  // Layout, page, dan StoreJsonLd dirender bersamaan, jadi dua batch dari dua
  // tempat berbeda bisa masuk bersamaan. Mengurutkan di dalam satu batch saja
  // tidak cukup kalau dua batch masuk bersamaan.
  let sedang = 0;
  let puncak = 0;
  const hitung = async <T,>(n: T) => {
    sedang++;
    puncak = Math.max(puncak, sedang);
    await new Promise((selesai) => setTimeout(selesai, 10));
    sedang--;
    return n;
  };

  const [a, b] = await Promise.all([
    dbBatch([() => hitung("a1"), () => hitung("a2")]),
    dbBatch([() => hitung("b1"), () => hitung("b2")]),
  ]);

  assert.equal(puncak, 1, `dua batch berjalan bareng: puncak ${puncak} langkah`);
  assert.deepEqual(a, ["a1", "a2"]);
  assert.deepEqual(b, ["b1", "b2"]);
});

test("batch yang gagal tidak membekukan batch berikutnya", async () => {
  await assert.rejects(
    () =>
      dbBatch([
        async () => {
          throw new Error("kegagalan buatan");
        },
      ]),
    /kegagalan buatan/
  );

  assert.deepEqual(await dbBatch([async () => "masih hidup"]), ["masih hidup"]);
});

test("statistik pool turun saat langkah di bawah selesai, bukan saat deadline menang", async () => {
  // Deadline yang menang hanya menolak pemanggil. Langkah di bawahnya bisa
  // jadi masih berjalan dan masih menahan koneksi driver, jadi jumlah aktif
  // di getPoolStats baru boleh turun ketika langkah itu benar-benar selesai.
  // Kalau turunnya mengikut race, pool yang sibuk terlihat kosong.
  const dasar = getPoolStats().aktif;

  assert.equal(await dbBatchStep(async () => "ok", 0, 1000), "ok");
  assert.equal(getPoolStats().aktif, dasar, "langkah yang selesai normal harus mengembalikan hitungan");

  const gerbang = Promise.withResolvers<void>();
  // Timer deadline di client.ts unref; interval ini menjaga event loop
  // tetap hidup sampai deadline berbunyi, sama seperti test macet di bawah.
  const jagaLoop = setInterval(() => {}, 20);
  try {
    const macet = dbBatchStep(
      async () => {
        await gerbang.promise;
        return "selesai";
      },
      0,
      30
    );
    await assert.rejects(macet, /lewat 30 ms tanpa jawaban/);
    assert.equal(
      getPoolStats().aktif,
      dasar + 1,
      "langkah di bawah masih berjalan sesudah deadline menang, hitungan tidak boleh turun dulu"
    );
    gerbang.resolve();
    // Penurunan dipasang pada promise di bawah sebagai microtask; beberapa
    // putaran microtask menjamin handler itu sudah jalan.
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    assert.equal(
      getPoolStats().aktif,
      dasar,
      "hitungan harus turun begitu langkah di bawah selesai, tanpa double-decrement"
    );
  } finally {
    gerbang.resolve();
    clearInterval(jagaLoop);
  }
});

test("langkah yang menggantung ditolak, bukan dibiarkan mengunci antrean", async () => {
  // Tidak ada galat dari driver untuk query yang mengantre, dan statement_timeout
  // juga tidak berlaku karena statement-nya tidak pernah sampai ke server.
  // Tanpa batas waktu di sini, satu langkah yang tidak resolve membekukan
  // seluruh instance.
  assert.ok(DB_BATCH_STEP_TIMEOUT_MS > 0, "batas waktu langkah harus bernilai");

  const macet = () => new Promise<never>(() => {});
  // Timer batas waktu di client.ts memang unref, supaya tidak menahan proses.
  // Di test justru itu masalahnya: tanpa satu pegangan hidup, event loop
  // habis sebelum timer itu berbunyi dan test.runner melaporkan "Promise
  // resolution is still pending but the event loop has already resolved".
  const jagaLoop = setInterval(() => {}, 20);
  try {
    await assert.rejects(
      () => dbBatchStep(macet, 0, 30),
      /lewat 30 ms tanpa jawaban/
    );
  } finally {
    clearInterval(jagaLoop);
  }

  // Setelah langkahnya ditolak, antrean harus tetap bisa dipakai.
  assert.deepEqual(await dbBatch([async () => "setelah timeout"]), ["setelah timeout"]);
});

test("batch yang antre melewati batas tunggu ditolak, antrean tetap hidup", async () => {
  // Deadline langkah hanya bekerja setelah batch mulai berjalan. Batch yang
  // berdiri di belakang batch yang macet wajib ditolak setelah batas tunggu
  // dan tidak boleh ikut berjalan nanti ketika gilirannya tiba.
  assert.equal(DB_BATCH_QUEUE_WAIT_MS, 100, "test ini memakai batas antrean 100 ms dari env");
  let lepas: () => void = () => {};
  const gerbang = new Promise<void>((selesai) => {
    lepas = selesai;
  });
  const jagaLoop = setInterval(() => {}, 20);
  try {
    const pertama = dbBatch([
      async () => {
        await gerbang;
        return "pertama";
      },
    ]);
    const kedua = dbBatch([async () => "kedua"]);
    await assert.rejects(kedua, /batas tunggu 100 ms/);
    lepas();
    assert.deepEqual(await pertama, ["pertama"]);
    // Batch ketiga membuktikan antrean tidak teracuni oleh penolakan kedua.
    assert.deepEqual(await dbBatch([async () => "ketiga"]), ["ketiga"]);
  } finally {
    lepas();
    clearInterval(jagaLoop);
  }
});

test("dbBatch menolak pemanggilan di dalam dirinya sendiri", async () => {
  // Pemanggilan bersarang akan menunggu antrean yang ujungnya adalah dirinya
  // sendiri, jadi tidak akan pernah keluar. Guard ini yang mengubahnya jadi
  // galat yang bisa dibaca.
  let pesan = "";
  try {
    await dbBatch([
      async () => {
        try {
          await dbBatch([async () => "dalam"]);
        } catch (galat) {
          pesan = String((galat as Error).message);
          return "luar";
        }
        return "tidak melempar";
      },
    ]);
  } catch (galat) {
    pesan = String((galat as Error).message);
  }

  assert.match(pesan, /tidak boleh dipanggil di dalam dbBatch/);
});
test("snapshot publik dipakai bersama ketika pembacaan sedang berjalan", async () => {
  // Delapan pengunjung bersamaan dengan delapan query per render berarti 64
  // query, dan postgres.js tidak menguras antrean query yang menunggu koneksi.
  // Satu pembacaan yang dipakai bersama membuat|IDnya tetap oito query,
  // tanpa menyimpan data basi: yang dibagikan hanya pembacaan yang sedang
  // berjalan, jadi umurnya paling beberapa ratus milidetik.
  const sumber = await readFile(
    new URL("../src/lib/actions/public.ts", import.meta.url),
    "utf8"
  );

  assert.match(
    sumber,
    /bacaSnapshotBerjalan/,
    "getPublicSnapshot harus memakai satu pembacaan bersama saat masih berjalan"
  );
  assert.match(
    sumber,
    /bacaSnapshotBerjalan === dipakai\) \{\s*bacaSnapshotBerjalan = undefined;/,
    "hanya pembacaan milik permintaan ini boleh dikosongkan, dan hanya kalau "
      + "masih sama; permintaan lain yang ikut memakai tidak boleh ikut mengosongkan"
  );
  assert.match(
    sumber,
    /generasiSnapshotBerjalan = undefined;/,
    "generasi milik pembuat promise bersama ikut dikosongkan bersama promise-nya, "
      + "supaya penumpang sesudah invalidasi tidak menandai data lama sebagai segar"
  );
});
