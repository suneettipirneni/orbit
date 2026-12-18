import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { inspectAnkiPackage } from "@orbit/anki-renderer/node";
import { maintenanceCommands } from "../src/native/maintenance/index.ts";

function addNote(core: CoreCollection, fields: string[], type = "Basic") {
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: type });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = fields;
  return Number(core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 }).noteId);
}

test("live media check rechecks identity and usage before trash, restores original bytes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-owner-media-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using core = openCollection(join(dir, "collection.anki2"), {
    create: true,
    allowSnapshotReaders: true,
  });
  const commands = maintenanceCommands(core);
  const id = addNote(core, ["Habitat?", '<img src="missing.png">']);
  const flower = join(core.mediaDirectory, "flower.png"),
    unchanged = join(core.mediaDirectory, "sky.png");
  writeFileSync(flower, "original");
  writeFileSync(unchanged, "sky");
  const report = commands.mediaCheck();
  assert.deepEqual(report.missing, ["missing.png"]);
  assert.deepEqual(report.missingNotes, [id]);
  const [requested, second] = report.unused;
  assert.equal(requested.name, "flower.png");
  writeFileSync(flower, "replacement");
  assert.throws(
    () => commands.trashUnused({ ids: [requested.id, second.id] }),
    /changed or are now in use/,
  );
  assert.ok(existsSync(unchanged));
  const fresh = commands.mediaCheck();
  addNote(core, ["Cloud?", '<img src="sky.png">']);
  assert.throws(
    () => commands.trashUnused({ ids: fresh.unused.map((f) => f.id) }),
    /changed or are now in use/,
  );
  const after = commands.trashUnused({ ids: [fresh.unused[0].id] });
  assert.ok(after.haveTrash);
  assert(!existsSync(join(dir, "orbit-media")), "local cleanup created a sync journal");
  assert.equal(existsSync(flower), false);
  assert.ok(existsSync(unchanged));
  const restored = commands.restoreMediaTrash();
  assert.equal(restored.haveTrash, false);
  assert.deepEqual(
    restored.unused.map((x) => x.name),
    ["flower.png"],
  );
  assert.equal(readFileSync(flower, "utf8"), "replacement");
});

test("empty card cleanup retains a sibling, validates previews, can undo only its own operation; repair creates a current backup", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-owner-maintain-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using core = openCollection(join(dir, "collection.anki2"), {
    create: true,
    language: "en-US",
    allowSnapshotReaders: true,
  });
  const commands = maintenanceCommands(core);
  const nid = addNote(core, ["First", "Survives"]);
  const note = core.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "";
  core.invoke("UpdateNotes", { notes: [note] });
  const preview = commands.emptyCardCheck();
  assert.equal(preview.rows[0].noteId, nid);
  assert.equal(preview.rows[0].allEmpty, true);
  assert.equal(preview.rows[0].title, "Survives");
  assert.deepEqual(commands.deleteEmptyCards({ ticket: preview.ticket!, keepNotes: true }), {
    cards: 0,
    notes: 0,
    canUndo: false,
  });
  const next = commands.emptyCardCheck();
  note.fields[1] = "Survives editing";
  core.invoke("UpdateNotes", { notes: [note] });
  assert.throws(
    () => commands.deleteEmptyCards({ ticket: next.ticket!, keepNotes: false }),
    /changed/,
  );
  const remove = { ticket: commands.emptyCardCheck().ticket!, keepNotes: false };
  const receipt = commands.deleteEmptyCards(remove);
  assert.deepEqual(receipt, { cards: 1, notes: 1, canUndo: true });
  assert.deepEqual(commands.deleteEmptyCards(remove), receipt);
  commands.undoEmptyCardCleanup(remove);
  commands.undoEmptyCardCleanup(remove);
  assert.deepEqual(core.query("SELECT flds FROM notes WHERE id=?", [nid]), [
    ["\x1fSurvives editing"],
  ]);
  const removeAgain = { ticket: commands.emptyCardCheck().ticket!, keepNotes: false };
  commands.deleteEmptyCards(removeAgain);
  const orphan = addNote(core, ["Star?", "Sun"]);
  assert.throws(() => commands.undoEmptyCardCleanup(removeAgain), /newer undo step/);
  core.query("DELETE FROM notes WHERE id=?", [orphan]);
  const result = commands.repairDatabase();
  assert.ok(result.repairs.length);
  assert.equal(result.summary, "Database rebuilt and optimized.");
  assert.deepEqual(core.query("SELECT count(*) FROM cards"), [[0]]);
  const backup = readdirSync(join(dir, "backups")).find((f) => f.endsWith(".colpkg"));
  assert.ok(backup);
  assert.equal((await inspectAnkiPackage(join(dir, "backups", backup))).counts.cards, 1);
  assert.equal(commands.repairDatabase().repairs.length, 0);
});

test("keep notes removes empty siblings and retains one card on an all-empty note", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-owner-empty-siblings-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using core = openCollection(join(dir, "collection.anki2"), { create: true });
  const commands = maintenanceCommands(core);
  const nid = addNote(core, ["alpha", "beta"], "Basic (and reversed card)");
  const cards = core
    .query("SELECT id FROM cards WHERE nid=? ORDER BY ord", [nid])
    .flat()
    .map(Number);
  assert.equal(cards.length, 2);
  const note = core.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "";
  core.invoke("UpdateNotes", { notes: [note] });
  const partial = commands.emptyCardCheck();
  assert.equal(partial.rows[0].allEmpty, false);
  assert.equal(partial.rows[0].totalCards, 2);
  assert.deepEqual(partial.rows[0].cards, [cards[1]]);
  const first = { ticket: partial.ticket!, keepNotes: true };
  assert.deepEqual(commands.deleteEmptyCards(first), { cards: 1, notes: 0, canUndo: true });
  assert.deepEqual(core.query("SELECT id FROM cards WHERE nid=?", [nid]), [[cards[0]]]);
  commands.undoEmptyCardCleanup(first);
  note.fields[0] = "";
  core.invoke("UpdateNotes", { notes: [note] });
  const all = commands.emptyCardCheck();
  assert.equal(all.rows[0].allEmpty, true);
  assert.equal(all.rows[0].totalCards, 2);
  assert.deepEqual(commands.deleteEmptyCards({ ticket: all.ticket!, keepNotes: true }), {
    cards: 1,
    notes: 0,
    canUndo: true,
  });
  assert.deepEqual(core.query("SELECT id FROM cards WHERE nid=?", [nid]), [[all.rows[0].cards[0]]]);
});

test("a local-only media check still normalizes a filename and the note that uses it", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-local-media-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using core = openCollection(join(dir, "collection.anki2"), { create: true });
  const nid = addNote(core, ["Listen", "[sound:sky^.mp3]"]);
  const original = join(core.mediaDirectory, "sky^.mp3");
  writeFileSync(original, "recording");
  assert.deepEqual(maintenanceCommands(core).mediaCheck().missing, []);
  assert.equal(existsSync(original), false);
  assert.equal(readFileSync(join(core.mediaDirectory, "sky.mp3"), "utf8"), "recording");
  assert.equal(core.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1], "[sound:sky.mp3]");
  assert.deepEqual(core.query("SELECT name FROM sqlite_schema WHERE name GLOB 'orbit_*'"), []);
});
