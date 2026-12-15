import assert from "node:assert/strict";
import test from "node:test";
import { conversionCommands } from "../../../packages/collection/src/native/editor/convert.ts";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { answer, fixture, grade } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

function reverseCard(db: CoreCollection, id: number) {
  const editor = conversionCommands(db);
  const scope = editor.noteTypeChangeScope({ mode: "cards", ids: [id] });
  const target = scope.types.find((type) => type.name === "Basic (and reversed card)");
  assert(target);
  const mapping = editor.noteTypeMapping({ ticket: scope.ticket, targetId: target.id });

  return {
    apply: () => editor.convertNoteType({ ticket: mapping.ticket, fields: [1, 0], cards: [-1, 0] }),
    undo: () => editor.undoTypeConversion(mapping),
  };
}

test("changing note type moves the reviewed card, creates its sibling and undoes on both devices", async (t) => {
  const { db, audit, peer } = await auditPair(fixture(t));
  await audit(() => grade(db, "good"));
  const [[id, nid]] = db.query("SELECT id,nid FROM cards WHERE reps=1");
  const history = db.query("SELECT * FROM revlog ORDER BY id");
  const cards = () =>
    peer.db.query("SELECT id,ord,reps FROM cards WHERE nid=? ORDER BY ord", [nid]);
  const fields = () => peer.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields;
  const original = fields();
  const conversion = reverseCard(db, Number(id));
  // The original is now the second card. A new sibling at position
  // zero must not inherit its review count or the history linked by ID.
  await audit(conversion.apply);
  const converted = cards();
  assert.equal(converted.length, 2);
  assert.deepEqual(converted[1], [id, 1, 1]);
  assert.notEqual(converted[0][0], id);
  assert.deepEqual(converted[0].slice(1), [0, 0]);
  assert.deepEqual(fields(), [...original].reverse());
  assert.deepEqual(peer.db.query("SELECT * FROM revlog ORDER BY id"), history);

  await audit(conversion.undo);
  assert.deepEqual(cards(), [[id, 0, 1]]);
  assert.deepEqual(fields(), original);
  assert.deepEqual(peer.db.query("SELECT * FROM revlog ORDER BY id"), history);
});

for (const first of ["grade", "conversion"]) {
  test(
    "a simultaneous offline grade stays with the mapped card with " + first + " first",
    async (t) => {
      const { owner, peer, db } = await auditPair(fixture(t));
      const [[id, nid]] = db.query("SELECT id,nid FROM cards ORDER BY id");
      // After reversing both the fields and the template this is still
      // the same question. The grade refers to the card's permanent ID.
      reverseCard(db, Number(id)).apply();
      answer(peer.db, id, "GOOD", Date.now(), 1300);
      await checkReplicas(first === "grade" ? [peer, owner] : [owner, peer], 0);
      const cards = db.query("SELECT id,ord,reps FROM cards WHERE nid=? ORDER BY ord", [nid]);
      assert.equal(cards.length, 2);
      assert.deepEqual(cards[1], [id, 1, 1]);
      assert.deepEqual(cards[0].slice(1), [0, 0]);
      assert.deepEqual(db.query("SELECT cid,ease FROM revlog"), [[id, 3]]);
    },
  );
}

for (const first of ["edit", "conversion"]) {
  test(
    "a stale answer edit and a field-swapping conversion stay separate with " + first + " first",
    async (t) => {
      const { db, owner, peer } = await auditPair(fixture(t));
      const [[id, nid]] = db.query("SELECT id,nid FROM cards ORDER BY id");
      const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
      const before = [...note.fields];
      assert.notEqual(before[0], before[1]);
      reverseCard(db, Number(id)).apply();
      note.fields[1] = "Answer written before the conversion";
      peer.db.invoke("UpdateNotes", { notes: [note] });

      // Both operations changed the text at the same position. Publishing
      // part of the conversion would create a sibling with the wrong front.
      await checkReplicas(first === "edit" ? [peer, owner] : [owner, peer], 1);
      const edited = first === "edit";
      for (const replica of [owner, peer]) {
        const visible = replica.db.invoke<{ fields: string[] }>("GetNote", { nid });
        assert.deepEqual(visible.fields, edited ? note.fields : [before[1], before[0]]);
        assert.deepEqual(replica.db.query("SELECT count(*) FROM cards WHERE nid=?", [nid]), [
          [edited ? 1 : 2],
        ]);
        assert.deepEqual(replica.db.query("SELECT count(*) FROM orbit_conflicts"), [[1]]);
      }
    },
  );
}

test("converting a reviewed note to cloze creates the second deletion without copying its grade", async (t) => {
  const { db, audit, peer } = await auditPair(fixture(t));
  await audit(() => grade(db, "easy"));
  const [[id, nid]] = db.query("SELECT id,nid FROM cards WHERE reps=1");
  const history = db.query("SELECT * FROM revlog ORDER BY id");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields = ["{{c1::Earth}} orbits the {{c2::Sun}}.", "One year"];
  await audit(() => db.invoke("UpdateNotes", { notes: [note] }));
  const editor = conversionCommands(db);
  const scope = editor.noteTypeChangeScope({ mode: "notes", ids: [Number(nid)] });
  const cloze = scope.types.find((type) => type.name === "Cloze");
  assert(cloze);
  const mapping = editor.noteTypeMapping({ ticket: scope.ticket, targetId: cloze.id });
  // Cloze positions come from the numbered deletions in the text.
  // The normal template picker does not choose the new sibling.
  assert(mapping.cloze);
  await audit(() =>
    editor.convertNoteType({ ticket: mapping.ticket, fields: [0, 1], cards: mapping.cardsMap }),
  );
  const cards = () =>
    peer.db.query("SELECT id,ord,reps FROM cards WHERE nid=? ORDER BY ord", [nid]);
  const converted = cards();
  assert.equal(converted.length, 2);
  assert.deepEqual(converted[0], [id, 0, 1]);
  assert.deepEqual(converted[1].slice(1), [1, 0]);
  assert.deepEqual(peer.db.query("SELECT * FROM revlog ORDER BY id"), history);
  await audit(() => editor.undoTypeConversion(mapping));
  assert.deepEqual(cards(), [[id, 0, 1]]);
  assert.deepEqual(peer.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields, note.fields);
  assert.deepEqual(peer.db.query("SELECT * FROM revlog ORDER BY id"), history);
});
