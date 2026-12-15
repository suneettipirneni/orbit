import assert from "node:assert/strict";
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { writeDeckPackage } from "../../../packages/anki-renderer/src/node/package/write-deck.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { transferCommands } from "../../../packages/collection/src/native/transfers/index.ts";
import { fixture, grade } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";

const identity = { profile: "Study", collectionId: "session" };

test("the mobile deck export leaves an offline grade and its pending upload intact", async (t) => {
  const group = fixture(t);
  const { db, owner, peer, audit } = await auditPair(group);
  const outPath = join(group.mac, "mobile.apkg");
  await audit(() => {
    grade(db, "easy");
    const graded = snapshot(db);
    const pending = owner.pending();
    assert.equal(owner.status().pending, 1);
    const [[id, cardId, rating]] = db.query("SELECT id,cid,ease FROM revlog");
    const receipt = () =>
      db.invoke("OrbitSync", { action: "reviewReceipt", entry: { id, cardId, rating } });
    assert.deepEqual(receipt(), { operationId: pending.packets[0].id });
    const library = () => db.invoke("OrbitSync", { action: "libraryItems" });
    const original = library();
    // Match Collection.exportDeck on iOS. The package writer shares the
    // live handle, so check both the study rows and the encrypted queue.
    db.invoke("ExportAnkiPackage", {
      outPath,
      options: { withScheduling: true, withDeckConfigs: true, withMedia: true },
      limit: { deckId: "1" },
    });
    assert(statSync(outPath).size > 0);
    assert.deepEqual(library(), original);
    assert.deepEqual(receipt(), { operationId: pending.packets[0].id });
    assert.deepEqual(db.invoke("OrbitSync", { action: "conflicts" }), { entries: [] });
    assert.deepEqual(snapshot(db), graded);
    assert.deepEqual(owner.pending(), pending);
  });
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
});

test("mapped text changes nothing after a stale preview and commits once even if the report cannot be saved", async (t) => {
  const group = fixture(t);
  const { db, owner, audit } = await auditPair(group);
  const transfers = transferCommands(db, identity);
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const path = join(group.mac, "notes.json");
  const logPath = join(group.mac, "report.pb");
  writeFileSync(
    path,
    JSON.stringify({
      default_deck: 1,
      default_notetype: Number(ntid),
      notes: [{ fields: ["What orbits Mars?", "Phobos"], tags: ["moons"] }],
    }),
  );
  const input = {
    ...identity,
    typeId: Number(ntid),
    deckId: 1,
    fields: ["Front", "Back"],
    path,
    logPath,
  };
  assert.throws(
    () => transfers.applyMappedNotes({ ...input, fields: ["Back", "Front"] }),
    /note type changed/i,
  );
  assert.equal(owner.status().pending, 0);
  // The receipt is a separate local file written after the save. Its
  // failure cannot be interpreted as a failed database transaction.
  writeFileSync(logPath, "occupied");
  await audit(() => {
    assert.deepEqual(transfers.applyMappedNotes(input), { found: 1, detailsSaved: false });
    assert.equal(owner.status().pending, 1);
  });
  await audit(() => db.invoke("Undo"));
});

test("a deck package carries its custom preset, assignment, note, card and review together", async (t) => {
  const group = fixture(t);
  const { db, peer, audit } = await auditPair(group);
  const databasePath = join(group.mac, "..", "export", "collection.anki2");
  const path = join(group.mac, "example.apkg");
  {
    using source = openCollection(databasePath, { create: true });
    const { id } = libraryCommands(source, "Study").createDeck({ name: "Satellites" });
    const presets = presetCommands(source);
    const { ticket, assigned } = presets.deckPresets({ deckId: id });
    presets.saveDeckPreset({ ticket, presetId: assigned, copyName: "Weekend study", changes: {} });
    const { ntid } = source.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const note = source.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["Largest moon?", "Ganymede"];
    source.invoke("AddNote", { note, deckId: id });
    source.invoke("SetCurrentDeck", { did: id });
    grade(source, "easy");
  }
  await writeDeckPackage({
    databasePath,
    outputPath: path,
    withDeckConfigs: true,
    withScheduling: true,
  });
  const transfers = transferCommands(db, identity);
  const options = {
    with_scheduling: true,
    with_deck_configs: true,
    merge_notetypes: false,
    update_notes: 0,
    update_notetypes: 0,
  };
  const prepared = {
    ...identity,
    kind: "deck" as const,
    filename: "example.apkg",
    path,
    logPath: join(group.mac, "deck.pb"),
    options,
    packageOptions: options,
    counts: { notes: 1 },
  };
  const keys = await audit(() => transfers.commitPreparedFile(prepared));
  for (const table of ["notes", "cards", "decks", "deck_config", "revlog"])
    assert(
      keys.some((key) => key.startsWith(table + ":")),
      table,
    );
  const [[id]] = peer.db.query("SELECT id FROM decks WHERE name='Satellites'");
  const { assigned } = presetCommands(peer.db).deckPresets({ deckId: Number(id) });
  assert.deepEqual(peer.db.query("SELECT name FROM deck_config WHERE id=?", [assigned]), [
    ["Weekend study"],
  ]);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  await audit(() => db.invoke("Undo"));
});
