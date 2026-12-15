import assert from "node:assert/strict";
import test from "node:test";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { fixture, grade } from "./fixture.ts";

function observed(group: ReturnType<typeof fixture>) {
  const owner = group.connect(group.mac);
  const { db } = owner;
  db.invoke("OrbitSync", { action: "enable", key: group.config.key, observeLocal: true });
  return {
    ...group,
    owner,
    db,
    take: () => db.invoke<string[]>("OrbitSync", { action: "takeLocalChanges" }),
  };
}

test("journal hints follow the savepoint, never relay echoes or failed grades", async (t) => {
  const group = fixture(t);
  group.config.url = (await group.startRelay()).url;
  const { db, owner, take, phone, connect } = observed(group);
  const peer = connect(phone);
  assert.deepEqual(take(), []);
  db.query(
    "CREATE TEMP TRIGGER interrupt_local BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => grade(db, "easy"));
  db.query("DROP TRIGGER interrupt_local");
  assert.deepEqual(take(), []);
  assert.equal(owner.status().pending, 0);
  grade(db, "easy");
  const [[id, cid]] = db.query("SELECT id,cid FROM revlog");
  assert.deepEqual(take(), [`cards:[${cid}]`, "decks:[1]", `revlog:[${id}]`]);
  assert.deepEqual(take(), []);
  const step = (device: typeof owner) => device.step(false, AbortSignal.timeout(5000));
  await step(owner);
  assert.equal(owner.status().pending, 0);
  assert.deepEqual(take(), []);
  peer.db.invoke("RenameDeck", { deckId: 1, newName: "Solar system" });
  await step(peer);
  await step(owner);
  assert.deepEqual(take(), []);
  assert.deepEqual(db.query("SELECT name FROM decks WHERE id=1"), [["Solar system"]]);
});

test("library and scheduling changes report no private names even without an undo step", (t) => {
  const { db, take, owner } = observed(fixture(t));
  const undo = () => db.invoke("GetUndoStatus");
  const before = undo();
  setConfig(db, "savedFilters", { "Exam next week": "tag:private" });
  setConfig(db, "collapseTime", 450);
  assert.deepEqual(undo(), before);
  assert.equal(owner.status().pending, 2);
  assert.deepEqual(take(), ["config", "library"]);
  assert.deepEqual(take(), []);
});

test("large local writes give the owner a bounded collection refresh", (t) => {
  const { db, take } = observed(fixture(t));
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (let i = 0; i < 36; i++) {
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["New question " + i, "Answer"];
    db.invoke("AddNote", { note, deckId: 1 });
  }
  const keys = take();
  assert(keys.includes("collection"));
  assert(keys.length <= 65);
  assert.deepEqual(take(), []);
});

test("reading CardStats before saving another note leaves the schedule available for a peer grade", async (t) => {
  const group = fixture(t);
  group.config.url = (await group.startRelay()).url;
  const { db, owner, take, phone, connect } = observed(group);
  const peer = connect(phone);
  const [[cid], [, nid]] = db.query("SELECT id,nid FROM cards ORDER BY due");
  const schedules = () => db.query("SELECT id,data FROM cards ORDER BY id");
  const before = schedules();
  const stats = db.invoke<{ reviews: number }>("CardStats", { cid });
  assert.equal(stats.reviews, 0);
  assert.deepEqual(schedules(), before);
  assert.deepEqual(db.query("SELECT kind FROM orbit_touched WHERE kind='cards'"), []);
  assert.deepEqual(take(), []);
  grade(peer.db, "easy");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "Jupiter, a gas giant";
  db.invoke("UpdateNotes", { notes: [note] });
  assert.deepEqual(take(), [`notes:[${nid}]`]);
  for (const client of [owner, peer, owner]) await client.step(false, AbortSignal.timeout(5000));
  for (const client of [owner, peer]) {
    assert.equal(client.status().conflicts, 0);
    assert.deepEqual(client.db.query("SELECT cid,ease FROM revlog"), [[cid, 4]]);
    assert.equal(
      client.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1],
      note.fields[1],
    );
  }
});

test("standalone set edits publish one library hint only after a successful save", (t) => {
  const { db, take, owner } = observed(fixture(t));
  const id = "ef794e07-a55f-4c9d-a06e-a3ec7b691caa";
  const refs = Array.from({ length: 80 }, (_, index) => ({
    note_guid: "member" + index,
    card_ord: 0,
  }));
  const edit = (edit: object) => db.invoke("OrbitSync", { action: "editStudySet", edit });
  const create = () => edit({ op: "create", set: { id, name: "Exam", refs } });
  db.query(
    "CREATE TEMP TRIGGER reject_set BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(create);
  assert.deepEqual(take(), []);
  assert.equal(owner.status().pending, 0);
  db.query("DROP TRIGGER reject_set");
  create();
  assert.deepEqual(take(), ["library"]);
  edit({ op: "add", id, refs });
  assert.deepEqual(take(), []);
  assert.equal(owner.status().pending, 1);
  edit({ op: "remove", id, refs: [refs[0]] });
  assert.deepEqual(take(), ["library"]);
  assert.equal(owner.status().pending, 2);
});
