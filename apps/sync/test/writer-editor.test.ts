import assert from "node:assert/strict";
import test from "node:test";
import { editorCommands } from "../../../packages/collection/src/native/editor/index.ts";
import {
  modelFor,
  updateModel,
  type Note,
} from "../../../packages/collection/src/native/editor/model.ts";
import { answer, fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

// A default restore can remove a template, its card, and a field in
// the same operation. Undo needs the original card ID, including its
// review history. Checking just the model name misses all three.
for (const equal of [false, true]) {
  test(
    "restore a note type and undo the loss of a graded sibling with " +
      (equal ? "equal" : "distinct") +
      " fields",
    async (t) => {
      const { db, peer, audit } = await auditPair(fixture(t));
      const editor = editorCommands(db);
      let modelId = 0;
      await audit(() => {
        modelId = editor.createStockType({ kind: "KIND_BASIC_AND_REVERSED", name: "Geography" }).id;
      });
      const model = modelFor(db, modelId);
      model.config.originalStockKind = "ORIGINAL_STOCK_KIND_UNKNOWN";
      model.fields.push({ name: "Reference", config: { ...model.fields[0].config, id: "755" } });
      await audit(() => updateModel(db, model));
      const note = db.invoke<Note>("NewNote", { ntid: modelId });
      note.fields = equal ? ["Rome", "Rome", "Rome"] : ["Rome", "Italy", "Atlas"];
      await audit(() => db.invoke("AddNote", { note, deckId: 1 }));
      const [[nid]] = db.query("SELECT id FROM notes WHERE mid=?", [modelId]);
      const cards = () =>
        peer.db.query("SELECT id,ord,reps FROM cards WHERE nid=? ORDER BY ord", [nid]);
      const fields = () => peer.db.invoke<Note>("GetNote", { nid }).fields;
      const cid = cards()[1][0];
      await audit(() => answer(db, cid, "EASY", Date.now(), 510));
      const before = cards();
      const history = peer.db.query("SELECT * FROM revlog");
      assert.equal(before[1][2], 1);
      const { ticket } = editor.previewRestoreType({ modelId });
      const args = { ticket, kind: "KIND_BASIC" as const };
      await audit(() => assert.deepEqual(editor.restoreType(args), { canUndo: true }));
      assert.deepEqual(cards(), [before[0]]);
      assert.deepEqual(fields(), note.fields.slice(0, 2));
      assert.equal(modelFor(peer.db, modelId).templates.length, 1);
      // A lost local reply can cause the dialog to resubmit the same
      // ticket. The retry must neither create another packet nor consume undo.
      assert.deepEqual(editor.restoreType(args), { canUndo: true });
      await audit(() => editor.undoRestoreType({ ticket }));
      assert.deepEqual(cards(), before);
      assert.deepEqual(fields(), note.fields);
      assert.deepEqual(peer.db.query("SELECT * FROM revlog"), history);
      assert.equal(modelFor(peer.db, modelId).templates.length, 2);
    },
  );
}

test("bulk field and tag replacement replays only the selected notes and undoes on both devices", async (t) => {
  const { db, audit, peer, owner } = await auditPair(fixture(t));
  const editor = editorCommands(db);
  const ids = db.query("SELECT id FROM notes ORDER BY id").map(([id]) => Number(id));
  const notes = ids.map((nid) => db.invoke<Note>("GetNote", { nid }));
  for (const note of notes) {
    note.fields = ["Region 007", "Region 007"];
    note.tags = ["region::007", "keep"];
  }
  await audit(() => db.invoke("UpdateNotes", { notes }));
  const read = () => ids.map((nid) => peer.db.invoke<Note>("GetNote", { nid }));
  const before = read();
  for (const target of ["field", "allFields", "tags"] as const) {
    const { ticket } = editor.replaceScope({ mode: "notes", ids: ids.slice(0, 2) });
    const args = {
      ticket,
      target,
      field: "Front",
      search: "0+(7)",
      replacement: "zone-$1",
      regex: true,
      matchCase: false,
    };
    const expected = { count: 2, canUndo: true };
    await audit(() => assert.deepEqual(editor.replaceNotes(args), expected));
    const after = read();
    assert.deepEqual(after[2], before[2]);
    for (const note of after.slice(0, 2)) {
      assert.deepEqual(note.fields, [
        target === "tags" ? "Region 007" : "Region zone-7",
        target === "allFields" ? "Region zone-7" : "Region 007",
      ]);
      assert.deepEqual(
        new Set(note.tags),
        new Set(["keep", target === "tags" ? "region::zone-7" : "region::007"]),
      );
    }
    assert.deepEqual(editor.replaceNotes(args), expected);
    assert.equal(owner.status().pending, 0);
    await audit(() => editor.undoReplaceNotes({ ticket }));
    assert.deepEqual(
      read().map((n) => [n.fields, n.tags]),
      before.map((n) => [n.fields, n.tags]),
    );
  }
});

test("deleting a cloned type and undoing it restores its settings, note and graded card", async (t) => {
  const { db, peer, audit } = await auditPair(fixture(t));
  const editor = editorCommands(db);
  const [[basic]] = db.query("SELECT mid FROM notes LIMIT 1");
  let modelId = 0;
  await audit(() => {
    modelId = editor.cloneType({ modelId: Number(basic), name: "Formula" }).id;
  });
  const settings = editor.latexSettings({ modelId });
  const header = settings.header + "\n% custom header";
  await audit(() => editor.saveLatexSettings({ ...settings, header, svg: !settings.svg }));
  const note = db.invoke<Note>("NewNote", { ntid: modelId });
  note.fields = ["Area", "Base times height"];
  await audit(() => db.invoke("AddNote", { note, deckId: 1 }));
  const [[cid]] = db.query("SELECT id FROM cards WHERE nid IN (SELECT id FROM notes WHERE mid=?)", [
    modelId,
  ]);
  await audit(() => answer(db, cid, "GOOD", Date.now(), 740));
  const contents = () =>
    peer.db.query(
      "SELECT c.id,c.reps,n.flds,r.ease FROM cards c JOIN notes n ON n.id=c.nid JOIN revlog r ON r.cid=c.id WHERE n.mid=?",
      [modelId],
    );
  const before = contents();
  assert.equal(before.length, 1);
  const { ticket } = editor.previewDeleteType({ modelId });
  await audit(() => editor.deleteType({ ticket }));
  assert.deepEqual(contents(), []);
  assert.throws(() => modelFor(peer.db, modelId), /no longer/);
  await audit(() => editor.undoDeleteType({ ticket }));
  assert.deepEqual(contents(), before);
  const restored = editorCommands(peer.db).latexSettings({ modelId });
  assert.equal(restored.header, header);
  assert.equal(restored.svg, !settings.svg);
});
