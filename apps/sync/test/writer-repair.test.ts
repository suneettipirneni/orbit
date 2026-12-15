import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { damagedSeed, checkRepair } from "./writers/repair.ts";
import { snapshot } from "./writers/snapshot.ts";

test("database repair moves the note, card and review together on both devices", async (t) => {
  const group = fixture(t);
  const future = damagedSeed(group);
  const { db, peer, audit } = await auditPair(group);
  const changed = await audit(() => db.invoke("CheckDatabase"));
  const hints = db.invoke<string[]>("OrbitSync", { action: "takeLocalChanges" });
  for (const table of ["notes", "cards", "revlog"]) {
    const moved = changed.filter((key) => key.startsWith(table + ":"));
    assert.equal(moved.length, 2, table + " needs both the retired and replacement ID");
    for (const key of moved) assert(hints.includes(key), "missing local invalidation for " + key);
  }
  checkRepair(db, future);
  checkRepair(peer.db, future);
  peer.db.close();
  checkRepair(group.connect(group.phone).db, future);
});

test("journal failure keeps all original IDs and a later repair can retry", async (t) => {
  const group = fixture(t);
  const future = damagedSeed(group);
  const { db, owner, peer, audit } = await auditPair(group);
  const original = snapshot(db);
  db.query(
    "CREATE TEMP TRIGGER stop_repair BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => db.invoke("CheckDatabase"), /disk full/);
  db.query("DROP TRIGGER stop_repair");
  assert.deepEqual(snapshot(db), original);
  assert.deepEqual(owner.status(), { cursor: 0, pending: 0, conflicts: 0 });
  assert.deepEqual(db.query("SELECT * FROM orbit_shadow"), []);
  assert.deepEqual(db.query("SELECT * FROM orbit_touched"), []);
  assert.deepEqual(db.invoke("OrbitSync", { action: "takeLocalChanges" }), []);
  await audit(() => db.invoke("CheckDatabase"));
  checkRepair(peer.db, future);
});
