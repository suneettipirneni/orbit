import assert from "node:assert/strict";
import test from "node:test";
import { maintenanceCommands } from "../../../packages/collection/src/native/maintenance/index.ts";
import { fixture, grade } from "./fixture.ts";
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

// The maintenance dialog can delete the last card on a note. The
// note, card and deletion markers must travel as a single change.
// Undo must reconnect the original ID with its previous review.
test("empty-card cleanup respects keep-notes and undo preserves the graded card", async (t) => {
  const { db, audit, peer, owner } = await auditPair(fixture(t));
  await audit(() => grade(db, "easy"));
  const [[nid, cid]] = db.query("SELECT nid,id FROM cards WHERE reps=1");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "";
  await audit(() => db.invoke("UpdateNotes", { notes: [note] }));
  const maintenance = maintenanceCommands(db);
  const history = peer.db.query("SELECT * FROM revlog");
  const check = () => {
    const { ticket, rows } = maintenance.emptyCardCheck();
    assert(ticket);
    assert.deepEqual(
      rows.map((row) => row.cards),
      [[cid]],
    );
    return ticket;
  };
  assert.deepEqual(maintenance.deleteEmptyCards({ ticket: check(), keepNotes: true }), {
    notes: 0,
    cards: 0,
    canUndo: false,
  });
  assert.equal(owner.status().pending, 0);
  const ticket = check();
  const keys = await audit(() => maintenance.deleteEmptyCards({ ticket, keepNotes: false }));
  assert(keys.includes("notes:[" + nid + "]"));
  assert(keys.includes("cards:[" + cid + "]"));
  assert(keys.some((key) => key.startsWith("graves:")));
  assert.deepEqual(peer.db.query("SELECT id FROM cards WHERE nid=?", [nid]), []);
  await audit(() => maintenance.undoEmptyCardCleanup({ ticket }));
  assert.deepEqual(peer.db.query("SELECT id,reps FROM cards WHERE nid=?", [nid]), [[cid, 1]]);
  assert.deepEqual(peer.db.query("SELECT * FROM revlog"), history);
});
