import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { checkInventory } from "./writers/snapshot.ts";
import test from "node:test";
import { fixture, grade } from "./fixture.ts";
import { importDeck } from "./import-fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { setConfig } from "../../../packages/collection/src/native/config.ts";

test("rows and emitted changes agree across grading, undo, redo, edits and deletion", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  await audit(() => grade(db, "good"));
  await audit(() => db.invoke("Undo"));
  await audit(() => db.invoke("Redo"));
  const [[nid, cid]] = db.query("SELECT nid,id FROM cards WHERE reps=0 ORDER BY id");
  const note = db.invoke<{ fields: string[]; tags: string[] }>("GetNote", { nid });
  note.fields[0] = "A new question";
  note.tags = ["revision"];
  await audit(() => db.invoke("UpdateNotes", { notes: [note] }));
  await audit(() => db.invoke("SetFlag", { cardIds: [cid], flag: 2 }));
  await audit(() => db.invoke("RenameDeck", { deckId: 1, newName: "Solar system" }));
  await audit(() => db.invoke("RemoveNotes", { noteIds: [nid] }));
});

test("shared preferences and library dictionaries publish only changed items", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  await audit(() => setConfig(db, "collapseTime", 600));
  await audit(() => setConfig(db, "savedFilters", { Learn: "is:learn", Review: "is:review" }));
  await audit(() => setConfig(db, "savedFilters", { Learn: "is:learn", New: "is:new" }));
});

test("fragmented import publishes every note, card and deck", async (t) => {
  const group = fixture(t);
  const { db, audit, peer } = await auditPair(group);
  const keys = await audit(() => importDeck(db, group.mac, 128, 190));
  for (const table of ["cards", "notes"])
    assert.equal(keys.filter((key) => key.startsWith(table + ":")).length, 128);
  assert(peer.status().cursor > 1, "expected multiple relay fragments");
});

test("note type edits rewrite the field order, notes and templates as one operation", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  const [[ntid]] = db.query("SELECT mid FROM notes LIMIT 1");
  const model = db.invoke<{
    fields: { name: string }[];
    templates: { config: { qFormat: string } }[];
  }>("GetNotetype", { ntid });
  model.fields.reverse();
  model.templates[0].config.qFormat = "<strong>{{Front}}</strong>";
  const keys = await audit(() => db.invoke("UpdateNotetype", model));
  for (const table of ["fields", "templates", "notes"])
    assert(
      keys.some((key) => key.startsWith(table + ":")),
      table,
    );
  await audit(() => db.invoke("Undo"));
});

test("an FSRS preset edit captures both the shared setting and deck config", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  const { allConfig } = db.invoke<{ allConfig: { config: { name: string } }[] }>(
    "GetDeckConfigsForUpdate",
    { did: 1 },
  );
  const config = allConfig[0].config;
  config.name = "Astronomy";
  const keys = await audit(() =>
    db.invoke("UpdateDeckConfigs", { targetDeckId: 1, configs: [config], fsrs: true }),
  );
  assert(keys.includes('config:["fsrs"]'));
  assert(keys.includes("deck_config:[1]"));
});

test("every upstream table is classified and every shared table has capture after restart", (t) => {
  const { mac, connect } = fixture(t);
  const owner = connect(mac);
  checkInventory(owner.db);
  owner.db.close();
  checkInventory(connect(mac).db);
});

test("paired study sets capture references and tombstones without modifying the card", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  const [[guid]] = db.query("SELECT guid FROM notes ORDER BY id LIMIT 1");
  const id = randomUUID();
  const refs = [{ note_guid: guid, card_ord: 0 }];
  const edit = (edit: object) => db.invoke("OrbitSync", { action: "editStudySet", edit });
  const created = await audit(() => edit({ op: "create", set: { id, name: "Study", refs } }));
  assert.deepEqual(
    created.map((key) => key.split(":")[0]),
    ["orbit_set_cards", "orbit_sets"],
  );
  await audit(() => edit({ op: "remove", id, refs }));
  await audit(() => edit({ op: "add", id, refs }));
  await audit(() => edit({ op: "rename", id, name: "Study later" }));
  await audit(() => edit({ op: "delete", id }));
  const [[deletedAt]] = db.query("SELECT deleted_at FROM orbit_sets WHERE id=?", [id]);
  await audit(() => edit({ op: "restore", id, deletedAt }));
});

test("both configuration commands roll back when the offline queue cannot accept the edit", async (t) => {
  const { db, auditRetry } = await auditPair(fixture(t));
  // Both routes use the same key so the second rollback must preserve
  // an existing value as well as leave the first missing key absent.
  await auditRetry(() => setConfig(db, "savedFilters", { Learn: "is:learn" }, false));
  await auditRetry(() => setConfig(db, "savedFilters", { Review: "is:review" }, true));
});
