import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { editorCommands } from "../src/native/editor/index.ts";

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-node-notes-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const editor = editorCommands(core);
  const type = (name: string) =>
    Number(core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: name }).ntid);
  const basic = type("Basic"),
    reverse = type("Basic (and reversed card)");
  let sequence = 0;
  function add(first: string) {
    const guid = "sample" + ++sequence;
    editor.createNote({
      guid,
      modelId: reverse,
      deckId: 1,
      names: ["Front", "Back"],
      fields: [first, "Origin"],
      tags: "space::stars planets",
    });
    return Number(core.query("SELECT id FROM notes WHERE guid=?", [guid])[0][0]);
  }
  const nid = add("<b>0007</b>"),
    other = add("Side note");
  const cards = () =>
    core.query("SELECT id,nid,ord,did,type,queue,due,ivl,reps FROM cards ORDER BY id");
  const ids = cards()
    .filter((row) => row[1] === nid)
    .map((row) => Number(row[0]));
  core.invoke("GradeNow", { cardIds: [ids[1]], rating: "EASY" });
  const fields = (id: number) => core.invoke<{ fields: string[] }>("GetNote", { nid: id }).fields;
  return { core, editor, basic, reverse, nid, other, ids, cards, fields, add };
}

test("deleting a card selection previews its sibling notes, rejects stale snapshots, retries and undoes exactly", async (t) => {
  const { core, editor, nid, ids, cards, add } = await fixture(t);
  const before = cards(),
    history = core.query("SELECT * FROM revlog ORDER BY id");
  const preview = () => editor.previewDeleteNotes({ mode: "cards", ids: [ids[0], ids[0]] });
  const p = preview();
  assert.deepEqual([p.notes, p.cards, p.siblings], [1, 2, 1]);
  assert.deepEqual(p.sample[0], {
    id: nid,
    cards: 2,
    title: "0007",
    type: "Basic (and reversed card)",
  });
  assert.throws(
    () => editor.previewDeleteNotes({ mode: "cards", ids: [ids[0], 99] }),
    /no longer exist/,
  );
  const args = { ticket: p.ticket };
  assert.deepEqual(editor.deleteNotes(args), { canUndo: true });
  assert.deepEqual(editor.deleteNotes(args), { canUndo: true });
  assert.deepEqual(core.query("SELECT id FROM notes WHERE id=?", [nid]), []);
  editor.undoDeleteNotes(args);
  editor.undoDeleteNotes(args);
  assert.deepEqual(cards(), before);
  assert.deepEqual(core.query("SELECT * FROM revlog ORDER BY id"), history);
  assert.throws(() => editor.deleteNotes(args), /undone/);
  const stale = preview();
  core.invoke("GradeNow", { cardIds: [ids[0]], rating: "HARD" });
  assert.throws(() => editor.deleteNotes(stale), /changed/);
  const next = preview();
  editor.deleteNotes(next);
  add("Unrelated addition");
  assert.deepEqual(editor.deleteNotes(next), { canUndo: false });
  assert.throws(() => editor.undoDeleteNotes(next), /newer undo/);
});

test("find and replace freezes the note IDs and preserves case, regex, retry and no-match semantics", async (t) => {
  const { core, editor, nid, other, ids, fields, add } = await fixture(t);
  const selected = editor.replaceScope({ mode: "cards", ids });
  assert.equal(selected.notes, 1);
  assert.deepEqual(new Set(selected.fields), new Set(["Front", "Back"]));
  const args = {
    ticket: selected.ticket,
    target: "field" as const,
    field: "Front",
    search: "(0+)(7)",
    replacement: "$2 planets",
    regex: true,
    matchCase: false,
  };
  assert.throws(() => editor.replaceNotes({ ...args, search: "(" }));
  assert.deepEqual(editor.replaceNotes(args), { count: 1, canUndo: true });
  assert.deepEqual(editor.replaceNotes(args), { count: 1, canUndo: true });
  assert.deepEqual(fields(nid), ["<b>7 planets</b>", "Origin"]);
  assert.deepEqual(fields(other), ["Side note", "Origin"]);
  editor.undoReplaceNotes(args);
  assert.deepEqual(fields(nid), ["<b>0007</b>", "Origin"]);
  assert.throws(() => editor.replaceNotes(args), /another edit/);
  const all = editor.replaceScope({ mode: "collection", ids: [] });
  const outside = add("Later");
  const tags = {
    ...args,
    ticket: all.ticket,
    target: "tags" as const,
    field: "",
    search: "^space::.*",
    replacement: "",
  };
  assert.deepEqual(editor.replaceNotes(tags), { count: 2, canUndo: true });
  assert.deepEqual(core.invoke<{ tags: string[] }>("GetNote", { nid }).tags, ["planets"]);
  assert(
    core.invoke<{ tags: string[] }>("GetNote", { nid: outside }).tags.includes("space::stars"),
  );
  const miss = editor.replaceScope({ mode: "notes", ids: [nid] });
  assert.deepEqual(
    editor.replaceNotes({ ...args, ticket: miss.ticket, search: "absent", regex: false }),
    { count: 0, canUndo: false },
  );
  assert.throws(() => editor.undoReplaceNotes(miss), /newer undo/);
  const stale = editor.replaceScope({ mode: "notes", ids: [other] });
  core.invoke("RemoveNotes", { noteIds: [other] });
  assert.throws(() => editor.replaceNotes({ ...args, ticket: stale.ticket }), /no longer exist/);
});

test("note type conversion preserves mapped card identities and reviews, rejects stale definitions and reverses cleanly", async (t) => {
  const { core, editor, basic, reverse, nid, ids, cards, fields } = await fixture(t);
  const scope = () => editor.noteTypeChangeScope({ mode: "cards", ids: [ids[0]] });
  const scope1 = scope();
  assert.deepEqual(
    [scope1.sourceId, scope1.notes, scope1.cards, scope1.siblings],
    [reverse, 1, 2, 1],
  );
  const map = () => editor.noteTypeMapping({ ticket: scope().ticket, targetId: basic });
  const stale = map();
  editor.setFieldPin({ modelId: basic, name: "Front", pinned: true });
  assert.throws(
    () => editor.convertNoteType({ ticket: stale.ticket, fields: [1, 0], cards: [1] }),
    /changed/,
  );
  const current = map();
  assert.deepEqual(current.cardCounts, [1, 1]);
  const apply = { ticket: current.ticket, fields: [1, 0], cards: [1] };
  assert.throws(() => editor.convertNoteType({ ...apply, fields: [0, 0] }), /only once/);
  const before = cards(),
    history = core.query("SELECT * FROM revlog ORDER BY id");
  assert.deepEqual(editor.convertNoteType(apply), { canUndo: true });
  assert.deepEqual(editor.convertNoteType(apply), { canUndo: true });
  assert.deepEqual(fields(nid), ["Origin", "<b>0007</b>"]);
  assert.equal(cards().filter((r) => r[1] === nid)[0][0], ids[1]);
  assert.deepEqual(core.query("SELECT * FROM revlog ORDER BY id"), history);
  editor.undoTypeConversion(current);
  assert.deepEqual(cards(), before);
  assert.throws(() => editor.convertNoteType(apply), /already applied/);
  const viaMenu = map();
  editor.convertNoteType({ ...apply, ticket: viaMenu.ticket });
  core.invoke("Undo");
  assert.throws(() => editor.convertNoteType({ ...apply, ticket: viaMenu.ticket }), /restored/);
  const same = editor.noteTypeMapping({ ticket: scope().ticket, targetId: reverse });
  assert.throws(
    () => editor.convertNoteType({ ticket: same.ticket, fields: [0, 1], cards: [0, 1] }),
    /different note type/,
  );
});

test("type deletion protects a changed scope and restores the type, notes, sibling schedules and reviews together", async (t) => {
  const { core, editor, basic, reverse, nid, cards, add } = await fixture(t);
  const preview = () => editor.previewDeleteType({ modelId: reverse });
  const original = preview();
  assert.deepEqual(
    [original.name, original.notes, original.cards],
    ["Basic (and reversed card)", 2, 4],
  );
  add("Third note");
  assert.throws(() => editor.deleteType(original), /changed/);
  const before = cards(),
    history = core.query("SELECT * FROM revlog ORDER BY id");
  const type = core.invoke("GetNotetype", { ntid: reverse });
  const note = core.invoke("GetNote", { nid });
  const scope = preview();
  assert.deepEqual(editor.deleteType(scope), { canUndo: true });
  assert.deepEqual(editor.deleteType(scope), { canUndo: true });
  assert.equal(cards().length, 0);
  assert.equal(core.query("SELECT id FROM notetypes WHERE id=?", [reverse]).length, 0);
  editor.undoDeleteType(scope);
  editor.undoDeleteType(scope);
  assert.deepEqual(core.invoke("GetNotetype", { ntid: reverse }), type);
  assert.deepEqual(core.invoke("GetNote", { nid }), note);
  assert.deepEqual(cards(), before);
  assert.deepEqual(core.query("SELECT * FROM revlog ORDER BY id"), history);
  assert.throws(() => editor.deleteType(scope), /restored/);
  const unused = editor.previewDeleteType({ modelId: basic });
  assert.deepEqual([unused.notes, unused.cards], [0, 0]);
  editor.deleteType(unused);
  add("Later edit");
  assert.throws(() => editor.undoDeleteType(unused), /newer undo/);
  assert.deepEqual(editor.deleteType(unused), { canUndo: false });
});

test("the final note type is protected even when the other type is removed after the preview", async (t) => {
  const { core, editor, basic, reverse } = await fixture(t);
  const scope = editor.previewDeleteType({ modelId: basic });
  for (const [id] of core.query("SELECT id FROM notetypes WHERE id<>?", [basic]))
    core.invoke("RemoveNotetype", { ntid: id });
  assert.throws(() => editor.previewDeleteType({ modelId: basic }), /last one/);
  assert.throws(() => editor.deleteType(scope), /last one/);
  assert.throws(() => editor.previewDeleteType({ modelId: reverse }), /no longer/);
});

test("restoring an imported type to Basic keeps positional values and undo recovers removed fields and graded siblings", async (t) => {
  const { core, editor, reverse, nid, cards, fields, add } = await fixture(t);
  const { modelFor, updateModel } = await import("../src/native/editor/model.ts");
  const model = modelFor(core, reverse);
  model.name = "Astronomy notes";
  model.config.originalStockKind = "ORIGINAL_STOCK_KIND_UNKNOWN";
  model.config.css = ".card { color: navy }";
  model.fields.push({ name: "Reference", config: { ...model.fields[0].config, id: "755" } });
  updateModel(core, model);
  const note = core.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[2] = "Atlas entry";
  core.invoke("UpdateNotes", { notes: [note] });
  const preview = () => editor.previewRestoreType({ modelId: reverse });
  const p = preview();
  assert.equal(p.original, null);
  assert.equal(p.choices.length, 6);
  assert.deepEqual(p.fields, ["Front", "Back", "Reference"]);
  assert.deepEqual([p.notes, p.cards], [2, 4]);
  const args = { ticket: p.ticket, kind: "KIND_BASIC" as const };
  const before = cards(),
    history = core.query("SELECT * FROM revlog ORDER BY id");
  assert.deepEqual(editor.restoreType(args), { canUndo: true });
  assert.deepEqual(editor.restoreType(args), { canUndo: true });
  assert.throws(() => editor.restoreType({ ...args, kind: "KIND_CLOZE" }), /Reopen/);
  assert.deepEqual(fields(nid), ["<b>0007</b>", "Origin"]);
  assert.deepEqual(
    cards(),
    before.filter((row) => row[2] === 0),
  );
  assert.equal(modelFor(core, reverse).name, "Astronomy notes");
  assert.equal(preview().original, "KIND_BASIC");
  assert.notEqual(modelFor(core, reverse).config.css, model.config.css);
  editor.undoRestoreType(p);
  assert.deepEqual(cards(), before);
  assert.deepEqual(core.query("SELECT * FROM revlog ORDER BY id"), history);
  assert.deepEqual(fields(nid), ["<b>0007</b>", "Origin", "Atlas entry"]);
  assert.equal(modelFor(core, reverse).config.css, model.config.css);
  assert.throws(() => editor.restoreType(args), /Reopen/);
  const known = editor.previewRestoreType({
    modelId: Number(core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }).ntid),
  });
  assert.equal(known.original, "KIND_BASIC");
  assert.throws(() => editor.restoreType({ ticket: known.ticket, kind: "KIND_CLOZE" }), /original/);
  const stale = preview();
  core.invoke("GradeNow", { cardIds: [Number(before[0][0])], rating: "GOOD" });
  assert.throws(() => editor.restoreType({ ...args, ticket: stale.ticket }), /changed/);
  const fresh = preview();
  editor.restoreType({ ...args, ticket: fresh.ticket });
  add("Newer change");
  assert.throws(() => editor.undoRestoreType(fresh), /newer undo/);
});

test("all six recorded stock origins restore their definitions and preserve LaTeX settings", async (t) => {
  const { core, editor } = await fixture(t);
  const { stockNoteTypes, isStockNoteType } = await import("@orbit/contracts");
  const { modelFor, updateModel } = await import("../src/native/editor/model.ts");
  for (const kind of Object.keys(stockNoteTypes).filter(isStockNoteType)) {
    const { id } = editor.createStockType({ kind, name: "Restore " + kind });
    const stock = modelFor(core, id);
    const custom = modelFor(core, id);
    custom.templates[0].name = "Custom template";
    custom.config.css = ".card {color:purple}";
    custom.config.latexPre = "Custom LaTeX header";
    updateModel(core, custom);
    const preview = editor.previewRestoreType({ modelId: id });
    assert.equal(preview.original, kind);
    const args = { ticket: preview.ticket, kind };
    editor.restoreType(args);
    const restored = modelFor(core, id);
    assert.deepEqual(
      restored.fields.map((f) => f.name),
      stock.fields.map((f) => f.name),
    );
    assert.equal(restored.templates[0].config.qFormat, stock.templates[0].config.qFormat);
    assert.equal(restored.config.css, stock.config.css);
    assert.equal(restored.config.latexPre, "Custom LaTeX header");
    editor.undoRestoreType(preview);
    assert.equal(modelFor(core, id).templates[0].name, "Custom template");
  }
});

test("restore retries detect native menu Undo and preserve Redo", async (t) => {
  const { core, editor, reverse } = await fixture(t);
  const { modelFor, updateModel } = await import("../src/native/editor/model.ts");
  const model = modelFor(core, reverse);
  model.config.css = ".card {color: teal}";
  updateModel(core, model);
  const preview = editor.previewRestoreType({ modelId: reverse });
  const args = { ticket: preview.ticket, kind: "KIND_BASIC_AND_REVERSED" as const };
  editor.restoreType(args);
  const restoredCss = modelFor(core, reverse).config.css;
  core.invoke("Undo");
  const undoState = core.invoke("GetUndoStatus");
  assert.equal(modelFor(core, reverse).config.css, model.config.css);
  assert.throws(() => editor.restoreType(args), /original note type was restored/);
  assert.deepEqual(core.invoke("GetUndoStatus"), undoState);
  core.invoke("Redo");
  assert.equal(modelFor(core, reverse).config.css, restoredCss);
  assert.deepEqual(editor.restoreType(args), { canUndo: false });
});
