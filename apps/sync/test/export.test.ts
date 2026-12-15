import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { extractDatabase } from "../../../packages/anki-renderer/src/node/package/archive.ts";
import { writeCollectionPackage } from "../../../packages/anki-renderer/src/node/package/write-collection.ts";
import { python } from "../../../packages/collection/test/legacy-engine.ts";
import { fixture, grade } from "./fixture.ts";

// Look at the actual SQLite image before a reader can upgrade its schema
// or rebuild indexes. Checking just the table list misses old data left
// in the free pages of a database after DROP TABLE.
async function inspect(path: string, version: number, secrets: string[], title = "New title") {
  await using file = await open(path);
  const database = path + ".sqlite";
  await extractDatabase(file, (await file.stat()).size, database, 16 * 1024 * 1024);
  const bytes = await readFile(database);
  for (const secret of secrets)
    assert(!bytes.includes(Buffer.from(secret)), "Private replica data survived in " + path);
  using snapshot = new DatabaseSync(database, { readOnly: true });
  assert.equal(snapshot.prepare("SELECT ver FROM col").get()?.ver, version);
  assert.deepEqual(
    snapshot.prepare("SELECT name FROM sqlite_schema WHERE name GLOB 'orbit_*'").all(),
    [],
  );
  assert.equal(
    snapshot.prepare("SELECT count(*) AS n FROM notes WHERE flds LIKE ?").get(title + "%")?.n,
    1,
  );
  assert.equal(snapshot.prepare("SELECT count(*) AS n FROM revlog WHERE ease=3").get()?.n, 1);
}

test("backups and exports retain offline study without copying the replica", async (t) => {
  const { mac, config, connect } = fixture(t);
  const peer = connect(mac);
  const { db } = peer;
  const privateTitle = "Private study set 067ec0c8";
  const nid = db.query("SELECT min(id) FROM notes")[0][0];
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  // The former text can survive in a private before-image while the
  // edited text is already visible. Only the latter belongs in Anki.
  const previousTitle = note.fields[0];
  note.fields[0] = "New title";
  db.invoke("UpdateNotes", { notes: [note] });
  db.invoke("OrbitSync", {
    action: "editStudySet",
    edit: {
      op: "create",
      set: {
        id: "f5a9d8f2-cc90-4539-897b-12d30aca8ee0",
        name: privateTitle,
        refs: [{ note_guid: "portable", card_ord: 2 }],
      },
    },
  });
  grade(db, "good");
  const before = peer.pending();
  assert.equal(before.packets.length, 3);
  const secrets = [
    previousTitle,
    privateTitle,
    config.key,
    config.token,
    ...before.packets.map((p) => p.id),
  ];
  const expected = Object.fromEntries(
    [
      "SELECT id,guid,flds,tags FROM notes ORDER BY id",
      "SELECT id,nid,did,ord,type,queue,due,ivl,factor,reps,lapses,left FROM cards ORDER BY id",
      "SELECT id,cid,ease,ivl,lastIvl,factor,time,type FROM revlog ORDER BY id",
      "SELECT id,name FROM decks ORDER BY id",
    ].map((sql) => [sql, db.query(sql)]),
  );

  const backupFolder = join(mac, "backups");
  await mkdir(backupFolder);
  db.invoke("CreateBackup", { backupFolder, force: true, waitForCompletion: true });
  const backup = join(backupFolder, (await readdir(backupFolder))[0]);
  await inspect(backup, 18, secrets);
  const archives = [backup];
  const { databasePath } = db;
  for (const legacy of [false, true]) {
    const outputPath = join(mac, legacy ? "legacy.colpkg" : "modern.colpkg");
    await writeCollectionPackage({ databasePath, outputPath, legacy });
    await inspect(outputPath, legacy ? 11 : 18, secrets);
    archives.push(outputPath);
  }
  assert.deepEqual(peer.pending(), before);
  db.close();

  // This lower-level Anki RPC consumes its open collection. Run it on a
  // fresh handle without turning on capture. Privacy depends on what's
  // in the file, even when nobody has opened the sync engine yet.
  for (const legacy of [false, true]) {
    const outPath = join(mac, legacy ? "native-legacy.colpkg" : "native.colpkg");
    const source = openCollection(databasePath);
    source.invoke("ExportCollectionPackage", { outPath, includeMedia: false, legacy });
    await inspect(outPath, legacy ? 11 : 18, secrets);
    archives.push(outPath);
  }
  const reopened = connect(mac);
  assert.deepEqual(reopened.pending(), before);
  assert.deepEqual(reopened.db.query("SELECT name FROM orbit_sets"), [[privateTitle]]);

  const interpreter = process.env.ORBIT_STOCK_ANKI_PYTHON ?? python;
  await t.test(
    "stock Anki imports, checks and reopens every archive",
    {
      skip:
        !process.env.ORBIT_STOCK_ANKI_PYTHON &&
        !existsSync(python) &&
        "Run uv sync --frozen for stock Anki",
    },
    () => {
      execFileSync(
        interpreter,
        ["-I", join(import.meta.dirname, "stock-archive.py"), ...archives],
        {
          input: JSON.stringify(expected),
        },
      );
    },
  );
});

test("unknown private objects block publication and leave prior backups intact", async (t) => {
  const { mac, connect } = fixture(t);
  const peer = connect(mac);
  grade(peer.db, "easy");
  const before = peer.pending();
  peer.db.query("CREATE TABLE orbit_future_private(data TEXT)");
  const backupFolder = join(mac, "backups");
  await mkdir(backupFolder);
  const previous = join(backupFolder, "backup-2024-01-01-01.02.03.colpkg");
  await writeFile(previous, "prior");
  assert.throws(
    () =>
      peer.db.invoke("CreateBackup", {
        backupFolder,
        force: true,
        waitForCompletion: true,
      }),
    /Unrecognized Orbit data/,
  );
  assert.equal((await readdir(backupFolder)).length, 1);
  assert.equal(await readFile(previous, "utf8"), "prior");
  const outputPath = join(mac, "blocked.colpkg");
  await assert.rejects(
    writeCollectionPackage({ databasePath: peer.db.databasePath, outputPath }),
    /Unrecognized Orbit data/,
  );
  assert(!existsSync(outputPath));
  assert.deepEqual(peer.pending(), before);
});

test("quit backs up the most recent grade even while a reader holds an older snapshot", async (t) => {
  const { mac, cleanup, connect } = fixture(t);
  const databasePath = join(mac, "collection.anki2");
  const owner = startWorkspaceEngine({ databasePath, profile: "Study" });
  cleanup.push(async () => {
    owner.close();
    await owner.closed;
  });
  const turn = await owner.call("schedulerQueue", { deckId: 1 });
  assert(turn);
  // Holding this read transaction keeps SQLite from folding the newer
  // write-ahead log (WAL) pages into the main database file.
  using reader = new DatabaseSync(databasePath, { readOnly: true });
  reader.exec("BEGIN");
  const count = reader.prepare("SELECT count(*) AS n FROM revlog");
  assert.equal(count.get()?.n, 0);
  await owner.call("schedulerGrade", {
    turn: turn.turn,
    cardId: turn.cardId,
    deckId: 1,
    rating: 3,
    elapsedMs: 123,
  });
  await owner.call("quitWorkspace", {});
  assert.equal(await owner.closed, 0);
  assert.equal(count.get()?.n, 0);
  reader.exec("ROLLBACK");
  const folder = join(mac, "backups");
  const files = await readdir(folder);
  assert.equal(files.length, 1);
  const live = connect(mac);
  const pending = live.pending();
  assert.equal(pending.packets.length, 1);
  await inspect(join(folder, files[0]), 18, [pending.packets[0].id], "Closest star to Earth?");
});
