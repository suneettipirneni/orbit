import { stockNoteTypes, isStockNoteType } from "@orbit/contracts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { editorCommands } from "../src/native/editor/index.ts";
import { readEditableNote } from "../src/editable-note.ts";
import { readTemplateLayout, readFieldDefinition } from "../src/note-type-editors.ts";
import { readCreationOptions } from "../src/creation-options.ts";

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-node-editor-"));
  const path = join(dir, "日本語.anki2");
  const core = openCollection(path, { create: true, allowSnapshotReaders: true });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const editor = editorCommands(core);
  const id = (name: string) =>
    Number(core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: name }).ntid);
  return { path, core, editor, id };
}

test("editor saves once, carries pinned fields, detects stale edits and migrates field ordinals in one undo step", async (t) => {
  const { path, core, editor, id } = await setup(t);
  const modelId = id("Basic");
  editor.setFieldPin({ modelId, name: "Back", pinned: true });
  const input = {
    deckId: 1,
    modelId,
    names: ["Front", "Back"],
    fields: ["<b>Stars</b>", "Bright"],
    tags: "space　solar",
    guid: "draft1",
  };
  const next = editor.createNextNote(input);
  assert(next.guid && next.guid !== input.guid);
  assert.deepEqual(next.values, ["", "Bright"]);
  assert.deepEqual(next.tags, ["solar", "space"]);
  const options = await readCreationOptions(path, editor.previousNotes());
  assert.deepEqual(
    options.models.find((m) => m.id === modelId)?.fields.map((f) => f.html),
    ["", "Bright"],
  );
  const undo = core.invoke("GetUndoStatus");
  assert.equal(editor.createNote({ ...input, tags: "Solar space SPACE" }), null);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  assert.throws(
    () => editor.createNote({ ...input, fields: ["Conflicting", "Bright"] }),
    /different content/,
  );
  const noteId = Number(core.query("SELECT id FROM notes WHERE guid=?", [input.guid])[0][0]);
  const state = await readEditableNote(path, { noteId });
  const edit = {
    noteId,
    revision: state.revision,
    fields: ["Star", "Luminous"],
    tags: "astronomy",
  };
  editor.saveNote(edit);
  assert.throws(() => editor.saveNote(edit), /changed in the collection/);
  const base = await readFieldDefinition(path, modelId);
  const [front, back] = base.fields;
  const modified = {
    ...base,
    name: "Phenomena",
    sortIndex: 1,
    fields: [
      { ...back, name: "Response" },
      { ...base.defaults, name: "Source", source: null, required: false },
      { ...front, name: "Prompt" },
    ],
  };
  editor.saveFields(modified);
  assert.deepEqual(
    (await readEditableNote(path, { noteId })).fields.map((f) => f.html),
    ["Luminous", "", "Star"],
  );
  assert.equal((await readFieldDefinition(path, modelId)).sortIndex, 1);
  assert.match((await readTemplateLayout(path, modelId)).templates[0].front, /\{\{Prompt\}\}/);
  assert.throws(() => editor.saveFields(modified), /changed/);
  core.invoke("Undo");
  assert.deepEqual(
    (await readEditableNote(path, { noteId })).fields.map((f) => f.html),
    ["Star", "Luminous"],
  );
  const remove = { ...(await readFieldDefinition(path, modelId)), fields: [front] };
  assert.throws(() => editor.saveFields(remove), /current note count/);
  editor.saveFields({ ...remove, confirmedRemovalCount: 1 });
  assert.equal((await readEditableNote(path, { noteId })).fields.length, 1);
  core.invoke("Undo");
  assert.throws(() => editor.cloneType({ modelId, name: "basic" }), /already/);
  const copy = editor.cloneType({ modelId, name: "Science copy" });
  assert.equal(id("Science copy"), copy.id);
});

test("draft layout preview and template migrations preserve saved faces, scheduling and removal confirmation", async (t) => {
  const { path, core, editor, id } = await setup(t);
  const modelId = id("Basic (and reversed card)");
  const draft = {
    deckId: 1,
    modelId,
    names: ["Front", "Back"],
    fields: ["North", "South"],
    tags: "Test",
    guid: "draft2",
  };
  editor.createNote(draft);
  const noteId = Number(core.query("SELECT id FROM notes WHERE guid=?", [draft.guid])[0][0]);
  const cards = () =>
    core.query("SELECT id FROM cards WHERE nid=? ORDER BY ord", [noteId]).map(([id]) => Number(id));
  const original = cards();
  const before = await readTemplateLayout(path, modelId);
  const plus = {
    name: "Sample",
    front: "Explain {{Back}} {{Tags}}",
    back: "{{FrontSide}} {{Front}}",
  };
  const change = {
    ...before,
    modelId,
    css: ".card{color:navy}",
    templates: [before.templates[1], plus, before.templates[0]],
    templateOrder: [1, null, 0],
  };
  const face = editor.previewLayout({
    ...change,
    index: 1,
    ordinal: 0,
    side: "question",
    values: ["East", "West"],
    tags: "Map",
    noteId,
    typedAnswer: "",
  });
  assert.match(face.html, /Explain West Map/);
  assert.match(face.html, /color:navy/);
  assert.equal(face.autoplay, false);
  assert.deepEqual(await readTemplateLayout(path, modelId), before);
  assert.deepEqual(cards(), original);
  editor.saveLayout(change);
  const added = cards();
  assert.equal(added[0], original[1]);
  assert.equal(added[2], original[0]);
  assert(!original.includes(added[1]));
  const current = await readTemplateLayout(path, modelId);
  const remove = {
    ...current,
    modelId,
    templates: current.templates.slice(1),
    templateOrder: [1, 2],
  };
  assert.throws(() => editor.saveLayout(remove), /affected cards/);
  editor.saveLayout({ ...remove, confirmedRemovalCounts: [1] });
  core.invoke("Undo");
  assert.deepEqual(cards(), added);
  const fresh = await readTemplateLayout(path, modelId);
  assert.throws(
    () =>
      editor.saveLayout({
        ...fresh,
        modelId,
        templates: fresh.templates.map((s, i) => (i === 0 ? { ...s, front: "{{Missing}}" } : s)),
      }),
    /Missing/,
  );
  const cloze = id("Cloze");
  const cbase = await readTemplateLayout(path, cloze);
  const preview = editor.previewLayout({
    ...cbase,
    modelId: cloze,
    index: 0,
    ordinal: 0,
    side: "question",
    values: ["{{c3::Three}} and {{c5::Five}}", ""],
    tags: "",
    noteId: 0,
    typedAnswer: "",
  });
  assert.deepEqual(preview.deletions, [3, 5]);
  assert.equal(preview.ordinal, 2);
  assert.match(preview.html, /Five/);
  assert.equal(core.query("SELECT count(*) FROM notes")[0][0], 1);
});

test("browser template overrides survive reopen, retain review faces, and clear independently", async (t) => {
  const { path, core, id, editor } = await setup(t);
  const modelId = id("Basic (and reversed card)");
  editor.createNote({
    deckId: 1,
    modelId,
    names: ["Front", "Back"],
    fields: ["Sky", "Blue"],
    tags: "",
    guid: "appearance",
  });
  const layout = () => readTemplateLayout(path, modelId);
  const base = await layout();
  const browser = { front: "Index {{Front}}", back: "Answer {{Back}}", font: "Georgia", size: 16 };
  const save = (source: typeof base, overrides: typeof base.templates) =>
    editor.saveLayout({ ...source, modelId, templates: overrides });
  save(
    base,
    base.templates.map((t, i) => (i === 1 ? { ...t, browser } : t)),
  );
  const edited = await layout();
  assert.deepEqual(
    edited.templates.map((t) => t.browser),
    [undefined, browser],
  );
  const next = edited.templates[1];
  assert.equal(next.front, base.templates[1].front);
  assert.equal(next.back, base.templates[1].back);
  const attempt = edited.templates.map((t, i) =>
    i === 1 ? { ...t, browser: { ...browser, font: "Menlo" } } : t,
  );
  assert.throws(() => save(base, attempt), /changed/);
  const { browser: _omitted, ...legacy } = next;
  save(edited, [edited.templates[0], { ...legacy, back: legacy.back + " Study" }]);
  const retained = await layout();
  assert.deepEqual(retained.templates[1].browser, browser);
  save(
    retained,
    retained.templates.map((t) => ({ ...t, browser: { front: "", back: "", font: "", size: 0 } })),
  );
  assert.equal((await layout()).templates[1].browser, undefined);
  core.invoke("Undo");
  assert.deepEqual((await layout()).templates, retained.templates);
});

test("new cards follow the destination of their template", async (t) => {
  const { path, core, editor, id } = await setup(t);
  const modelId = id("Basic (and reversed card)");
  const deck = core.invoke<{ name: string }>("NewDeck");
  deck.name = "Vocabulary::Production";
  const target = core.invoke<{ id: string }>("AddDeck", deck).id;
  const add = (guid: string) =>
    editor.createNote({
      guid,
      deckId: 1,
      modelId,
      names: ["Front", "Back"],
      fields: [guid, "Sky"],
      tags: "",
    });
  const cards = (guid: string) =>
    core.query(
      "SELECT c.id,c.did,c.due,c.reps FROM cards c JOIN notes n ON n.id=c.nid WHERE n.guid=? ORDER BY c.ord",
      [guid],
    );
  const layout = () => readTemplateLayout(path, modelId);
  const base = await layout();
  const save = (deckId: string | null) =>
    editor.saveLayout({
      ...base,
      modelId,
      templates: [base.templates[0], { ...base.templates[1], targetDeckId: deckId }],
    });
  const filtered = core.invoke<{ name: string; allowEmpty: boolean }>("GetOrCreateFilteredDeck", {
    did: 0,
  });
  filtered.name = "Cram";
  filtered.allowEmpty = true;
  const filteredId = core.invoke<{ id: string }>("AddOrUpdateFilteredDeck", filtered).id;
  add("before");
  const existing = cards("before");
  for (const invalid of [filteredId, "9223372036854775807"]) {
    assert.throws(() => save(invalid), /existing regular deck/);
  }
  save(target);
  const undo = core.invoke("GetUndoStatus");
  save(target);
  assert.deepEqual(core.invoke("GetUndoStatus"), undo);
  assert.deepEqual(cards("before"), existing);
  assert.equal((await layout()).templates[1].targetDeckId, target);
  add("routed");
  assert.deepEqual(
    cards("routed").map((row) => row[1]),
    [1, Number(target)],
  );
  const routed = cards("routed");
  const updated = await layout();
  editor.saveLayout({
    ...updated,
    modelId,
    templates: [updated.templates[0], { ...updated.templates[1], targetDeckId: null }],
  });
  add("cleared");
  assert.deepEqual(
    cards("cleared").map((row) => row[1]),
    [1, 1],
  );
  assert.deepEqual(cards("routed"), routed);
  const cloze = id("Cloze");
  const clozeLayout = await readTemplateLayout(path, cloze);
  assert.throws(
    () =>
      editor.saveLayout({
        ...clozeLayout,
        modelId: cloze,
        templates: [{ ...clozeLayout.templates[0], targetDeckId: target }],
      }),
    /Cloze cards/,
  );
});

test("image occlusion copies use tagged fields and detect source changes while allowing retries", async (t) => {
  const { path, core, editor, id } = await setup(t);
  core.invoke("AddImageOcclusionNotetype");
  const modelId = id("Image Occlusion");
  const base = await readFieldDefinition(path, modelId);
  const [masks, image, header, ...extra] = base.fields;
  editor.saveFields({
    ...base,
    fields: [
      { ...header, name: "Caption" },
      { ...image, name: "Picture" },
      { ...masks, name: "Regions" },
      ...extra,
    ],
  });
  const model = (await readCreationOptions(path)).models.find((m) => m.id === modelId)!;
  assert.equal(model.occlusionFields?.masks, 2);
  assert.equal(model.occlusionFields?.image, 1);
  const fields = model.fields.map(() => "");
  fields[1] = '<img src="phase.png">';
  fields[2] = "{{c1::image-occlusion:rect:left=0.2:top=0.2:width=0.3:height=0.4}}";
  const draft = {
    guid: "mask0",
    deckId: 1,
    modelId,
    fields,
    names: model.fields.map((f) => f.name),
    tags: "sky",
  };
  editor.createNote(draft);
  const noteId = Number(core.query("SELECT id FROM notes WHERE guid='mask0'")[0][0]);
  const original = await readEditableNote(path, { noteId });
  assert.deepEqual(original.occlusionFields, model.occlusionFields);
  assert.equal(original.cardCount, 1);
  const copy = { ...draft, guid: "copy1", source: { noteId, revision: original.revision } };
  editor.createNote(copy);
  editor.saveNote({ noteId, revision: original.revision, tags: "sky moon", fields });
  assert.throws(() => editor.createNote({ ...copy, guid: "copy2" }), /source note changed/);
  editor.createNote(copy);
  assert.equal(core.query("SELECT count(*) FROM notes")[0][0], 2);
});

test("pristine built-in note types retain upstream templates, fields and stock roles; creation can be undone", async (t) => {
  const { path, core, editor, id } = await setup(t);
  const basic = id("Basic");
  const base = await readFieldDefinition(path, basic);
  editor.saveFields({
    ...base,
    fields: base.fields.map((f, i) => (i ? f : { ...f, name: "My prompt" })),
  });
  for (const kind of Object.keys(stockNoteTypes).filter(isStockNoteType)) {
    const name = "Étude · " + stockNoteTypes[kind];
    const stock = core.invoke<{ json: string }>("GetStockNotetypeLegacy", { kind });
    const decode = (json: string) => JSON.parse(Buffer.from(json, "base64").toString("utf8"));
    const original = decode(stock.json);
    const added = editor.createStockType({ kind, name });
    assert.notEqual(added.id, basic);
    assert.equal(id(name), added.id);
    const stored = decode(
      core.invoke<{ json: string }>("GetNotetypeLegacy", { ntid: added.id }).json,
    );
    assert.equal(stored.originalStockKind, original.originalStockKind);
    assert.equal(stored.css, original.css);
    assert.deepEqual(
      stored.flds.map((f: { name: string; tag?: number }) => [f.name, f.tag]),
      original.flds.map((f: { name: string; tag?: number }) => [f.name, f.tag]),
    );
    assert.deepEqual(
      stored.tmpls.map(({ qfmt, afmt }: { qfmt: string; afmt: string }) => [qfmt, afmt]),
      original.tmpls.map(({ qfmt, afmt }: { qfmt: string; afmt: string }) => [qfmt, afmt]),
    );
    assert.throws(
      () => editor.createStockType({ kind, name: '"' + name.toUpperCase().normalize("NFD") + '"' }),
      /already/,
    );
    core.invoke("Undo");
    assert.equal(core.query("SELECT id FROM notetypes WHERE id=?", [added.id]).length, 0);
  }
  assert.equal((await readFieldDefinition(path, basic)).fields[0].name, "My prompt");
});

test("classic LaTeX options preserve the selected type and support exact text, retries and undo", async (t) => {
  const { core, editor, id } = await setup(t);
  const modelId = id("Basic");
  const original = editor.latexSettings({ modelId });
  assert.ok(original.header.includes("documentclass"));
  assert.equal(original.svg, false);
  const other = editor.latexSettings({ modelId: id("Cloze") });
  const saved = {
    ...original,
    header: original.header + "\n% unités α\n",
    footer: "\n" + original.footer + "\n",
    svg: true,
  };
  editor.saveLatexSettings(saved);
  const step = core.invoke("GetUndoStatus");
  editor.saveLatexSettings(saved);
  assert.deepEqual(step, core.invoke("GetUndoStatus"));
  const next = editor.latexSettings({ modelId });
  assert.deepEqual(next, { ...saved, revision: next.revision });
  assert.notEqual(next.revision, original.revision);
  assert.deepEqual(editor.latexSettings({ modelId: id("Cloze") }), other);
  assert.throws(() => editor.saveLatexSettings({ ...original, footer: "stale" }), /changed/);
  core.invoke("Undo");
  const undone = editor.latexSettings({ modelId });
  assert.deepEqual(undone, { ...original, revision: undone.revision });
});
