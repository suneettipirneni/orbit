import assert from "node:assert/strict";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { replicaLinkPath } from "../../../packages/collection/src/native/replica-files.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture, grade } from "./fixture.ts";
import { legacyAccount } from "./legacy-account.ts";
import { assertSameRows, snapshot } from "./writers/snapshot.ts";

// This backend has never opened the target. Its collection lock tells
// us nothing about the data that a file rename would discard.
function backupImporter(folder: string) {
  const source = openCollection(join(folder, "source.anki2"), { create: true });
  const backupFolder = join(folder, "backups");
  mkdirSync(backupFolder);
  source.invoke("CreateBackup", { backupFolder, force: true, waitForCompletion: true });
  source.invoke("CloseCollection");
  const backupPath = join(backupFolder, readdirSync(backupFolder)[0]);
  return (target: string, mediaTarget = target) =>
    source.invoke("ImportCollectionPackage", {
      backupPath,
      colPath: join(target, "collection.anki2"),
      mediaFolder: join(mediaTarget, "collection.media"),
      mediaDb: join(mediaTarget, "collection.media.db2"),
    });
}

test("a closed replica keeps its offline grade even if a separate backend tries to restore over it", async (t) => {
  const { connect, mac, phone, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const owner = connect(mac);
  grade(owner.db, "easy");
  const rows = snapshot(owner.db);
  const pending = owner.pending();
  owner.db.close();
  const local = join(mac, "..", "local");
  const restore = backupImporter(local);
  assert.throws(() => restore(mac), /Orbit Sync/);
  assert.throws(() => restore(local, mac), /Orbit Sync/);

  // The pairing file may have been lost in a partial restore. SQLite
  // still holds the only copy of the unsent grade.
  unlinkSync(join(mac, "orbit-sync.json"));
  assert.throws(() => restore(mac), /Orbit Sync/);
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const reopened = connect(mac);
  assertSameRows(rows, snapshot(reopened.db));
  assert.deepEqual(reopened.pending(), pending);
  const peer = connect(phone);
  await checkReplicas([reopened, peer], 0);
  assertSameRows(rows, snapshot(peer.db));
});

test("local restore supports a new or existing file, but stops at a surviving pairing marker", (t) => {
  const { mac } = fixture(t);
  const local = join(mac, "..", "local");
  const restore = backupImporter(local);
  restore(local);
  restore(local);
  const path = join(local, "collection.anki2");
  openCollection(path).close();
  unlinkSync(path);
  mkdirSync(join(local, "orbit-media"));
  assert.throws(() => restore(local), /Orbit Sync/);
});

test("raw Anki sync commands cannot publish or replace a paired collection before capture starts", async (t) => {
  const { connect, mac } = fixture(t);
  const { auth, requests } = await legacyAccount(t, mac);
  const owner = connect(mac);
  grade(owner.db, "good");
  const pending = owner.pending();
  owner.db.close();
  unlinkSync(join(mac, "orbit-sync.json"));
  {
    using db = openCollection(join(mac, "collection.anki2"));
    for (const [method, input] of [
      ["SyncStatus", auth],
      ["SyncCollection", { auth, syncMedia: true }],
      ["FullUploadOrDownload", { auth, upload: true }],
      ["FullUploadOrDownload", { auth, upload: false }],
      ["SyncMedia", auth],
    ] as const) {
      await assert.rejects(db.invokeAsync(method, input), /Orbit Sync/, method);
    }
    assert.deepEqual(db.query("SELECT ease FROM revlog"), [[3]]);
  }
  assert.deepEqual(requests, []);
  assert.deepEqual(connect(mac).pending(), pending);
});

test("losing both the link and cursor never grants local replacement rights over a surviving queue", (t) => {
  const { mac } = fixture(t);
  using db = openCollection(join(mac, "..", "damaged", "collection.anki2"), { create: true });
  assert.equal(replicaLinkPath(db), undefined);
  db.query("CREATE TABLE orbit_outbox(id TEXT)");
  db.query("INSERT INTO orbit_outbox VALUES ('offline')");
  assert.throws(() => replicaLinkPath(db), /seeded Orbit replica/);
  assert.deepEqual(db.query("SELECT * FROM orbit_outbox"), [["offline"]]);
});
