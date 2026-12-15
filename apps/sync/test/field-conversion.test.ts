import assert from "node:assert/strict";
import test from "node:test";
import { conversionCommands } from "../../../packages/collection/src/native/editor/convert.ts";
import { checkReplicas, signal, step } from "./deck-fixture.ts";
import { devices } from "./three-devices.ts";

// A mapping can preserve every byte of the original note text and still
// change what each column represents. Only the note type and the cards
// change. A competing field write needs a server decision in either order.
for (const first of ["conversion", "edit"]) {
  test(
    "converting to a different field definition with unchanged text, " + first + " first",
    async (t) => {
      const { a, b, c } = await devices(t);
      const [[nid, originalType]] = a.db.query("SELECT id,mid FROM notes ORDER BY id");
      const editor = conversionCommands(a.db);
      const scope = editor.noteTypeChangeScope({ mode: "notes", ids: [Number(nid)] });
      const target = scope.types.find((type) => type.name === "Basic (optional reversed card)");
      assert(target);
      const type = a.db.invoke<{ fields: { name: string }[] }>("GetNotetype", { ntid: target.id });
      type.fields[1].name = "Explanation";
      a.db.invoke("UpdateNotetype", type);
      await checkReplicas([a, b, c], 0);
      const mapping = editor.noteTypeMapping({ ticket: scope.ticket, targetId: target.id });
      const note = b.db.invoke<{ fields: string[] }>("GetNote", { nid });
      const original = note.fields.slice();
      editor.convertNoteType({ ticket: mapping.ticket, fields: [0, 1, -1], cards: [0, -1] });
      note.fields[1] = "offline answer";
      b.db.invoke("UpdateNotes", { notes: [note] });
      const [winner, late] = first === "edit" ? [b, a] : [a, b];
      await step(winner);
      const page = await late.exchange(signal());
      assert.deepEqual(
        page.changes.map((e) => e.verdict),
        ["accepted", "conflict"],
      );
      await checkReplicas([late, winner, c], 1);
      assert.deepEqual(c.db.query("SELECT mid FROM notes WHERE id=?", [nid]), [
        [first === "edit" ? originalType : target.id],
      ]);
      assert.deepEqual(
        c.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields,
        first === "edit" ? note.fields : [...original, ""],
      );
      if (first === "conversion") {
        const [entry] = c.inspect(null).entries;
        assert.equal(entry.canRestore, false);
        assert.equal(entry.fields[0].name, "Back");
        assert.equal(entry.fields[0].retained, "offline answer");
      }
    },
  );
}
