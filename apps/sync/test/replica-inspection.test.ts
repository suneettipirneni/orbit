import assert from "node:assert/strict";
import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { inspectReplica } from "../../../packages/collection/src/native/replica/inspect.ts";
import { replicaLinkPath } from "../../../packages/collection/src/native/replica-files.ts";
import { verifyReplicaSeed } from "../../../packages/collection/src/native/replica/join.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture, grade } from "./fixture.ts";

// Hide the stream instead of destroying it. Restoring that exact table
// lets the test prove the failed opens preserved an offline grade all
// the way through replay on another device.
//
//   grade -> hide stream -> reject open (with and without key file)
//             restore original stream -> upload -> one review on peer
test("a surviving queue cannot become a new local or newly enrolled collection", async (t) => {
  const { connect, mac, phone, startRelay, config } = fixture(t);
  config.url = (await startRelay()).url;
  const owner = connect(mac);
  const pending = () => owner.db.invoke("OrbitSync", { action: "hasPending" });
  assert.deepEqual(pending(), { pending: false });
  grade(owner.db, "easy");
  assert.deepEqual(pending(), { pending: true });
  const before = owner.pending();
  owner.db.close();
  const path = join(mac, "collection.anki2");
  const link = join(mac, "orbit-sync.json");
  {
    using db = openCollection(path);
    db.query("ALTER TABLE orbit_stream RENAME TO saved_stream");
    assert.deepEqual(inspectReplica(db), { state: "incomplete" });
    assert.throws(() => replicaLinkPath(db), /restore/i);
    unlinkSync(link);
    assert.throws(() => replicaLinkPath(db), /restore/i);
    assert.throws(() => db.invoke("OrbitSync", { action: "enable", key: config.key }));
    assert.deepEqual(db.query("SELECT name FROM sqlite_schema WHERE name='orbit_stream'"), []);
    db.query("ALTER TABLE saved_stream RENAME TO orbit_stream");
  }
  writeFileSync(link, JSON.stringify(config));
  const reopened = connect(mac);
  assert.deepEqual(reopened.pending(), before);
  const peer = connect(phone);
  await checkReplicas([reopened, peer], 0);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.deepEqual(reopened.db.invoke("OrbitSync", { action: "hasPending" }), { pending: false });
});

for (const damage of [
  "DELETE FROM orbit_stream",
  "UPDATE orbit_stream SET cursor=-1",
  "UPDATE orbit_stream SET identity='broken'",
  "DROP TABLE orbit_outbox",
]) {
  test("an incomplete snapshot cannot reset enrollment after " + damage, async (t) => {
    const { mac, config } = fixture(t);
    const path = join(mac, "collection.anki2");
    {
      using db = openCollection(path);
      assert.deepEqual(inspectReplica(db), { state: "paired", cursor: 0 });
      db.query(damage);
      assert.deepEqual(inspectReplica(db), { state: "incomplete" });
      assert.throws(() => db.invoke("OrbitSync", { action: "enable", key: config.key }));
      assert.deepEqual(inspectReplica(db), { state: "incomplete" });
    }
    await assert.rejects(verifyReplicaSeed(mac, config.key, 0), /Invalid snapshot/);
  });
}

test("a failed shelf import rolls back the receipt so a restart can retry it", (t) => {
  const { mac, connect } = fixture(t);
  const { db } = connect(mac);
  const status = () => db.invoke("OrbitSync", { action: "studySetImportStatus", source: "ios" });
  const retry = {
    action: "importStudySets",
    source: "ios",
    sets: [
      {
        id: "11111111-1111-1111-1111-111111111111",
        name: "offline",
        refs: [{ note_guid: "test", card_ord: 0 }],
      },
    ],
  };
  assert.deepEqual(status(), { imported: false });
  db.query(
    "CREATE TEMP TRIGGER fail_import BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => db.invoke("OrbitSync", retry), /disk full/);
  assert.deepEqual(status(), { imported: false });
  db.close();
  const restarted = connect(mac);
  assert.deepEqual(restarted.db.invoke("OrbitSync", retry), { imported: true });
  assert.deepEqual(restarted.db.invoke("OrbitSync", retry), { imported: false });
  assert.deepEqual(
    restarted.db.invoke("OrbitSync", { action: "studySetImportStatus", source: "ios" }),
    { imported: true },
  );
  assert.equal(restarted.status().pending, 1);
});

test("a committed packet wakes an empty poll once, never an empty suffix", (t) => {
  const { mac, connect } = fixture(t);
  const { db } = connect(mac);
  db.invoke("OrbitSync", { action: "observeTables", rows: true });
  const drain = () =>
    db.invoke<{ wake?: boolean }>("OrbitSync", { action: "takeTableChanges" }).wake;
  const watch = (after?: string) =>
    db.invoke<{ packets: { id: string }[] }>("OrbitSync", {
      action: "pending",
      watchOutbox: true,
      after,
    }).packets;
  assert.deepEqual(watch(), []);
  assert.equal(drain(), undefined);
  grade(db, "good");
  assert.equal(drain(), true);
  assert.equal(drain(), undefined);
  const [first] = watch();
  assert.deepEqual(watch(first.id), []);
  assert.equal(drain(), undefined);
});
