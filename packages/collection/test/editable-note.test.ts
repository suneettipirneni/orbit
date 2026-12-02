import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { EditableNote, EditTarget } from "@orbit/contracts";
import { clozeFieldOrdinals } from "@orbit/anki-renderer/node/template";
import { readEditableNote } from "../src/editable-note.ts";
import { python, root, startEngine } from "./legacy-engine.ts";

test("cloze editor fields follow front-template replacements, including Anki's case folding", () => {
  const names = ["Straße", "Extra", "Answer"];
  assert.deepEqual(
    [
      ...clozeFieldOrdinals(
        "{{#Extra}}{{type:cloze:STRASSE}}{{/Extra}}<!--{{cloze:Answer}}-->",
        names,
      ),
    ],
    [0],
  );
  assert.deepEqual([...clozeFieldOrdinals("{{cloze:Extra}}{{#Extra}}", names)], []);
});

test("editable notes match Anki for note and card targets and protect saves from stale drafts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-editable-note-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const expected: [EditTarget, EditableNote][] = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/editable-note.py"), path], {
      encoding: "utf8",
    }),
  );
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
  try {
    await engine.call("collectionReadContext", {});
    for (const [target, note] of expected)
      assert.deepEqual(await readEditableNote(path, target), {
        ...note,
        ...(note.noteType === "Image Occlusion" && { occlusionFields: { masks: 0, image: 1 } }),
      });
    const [target, note] = expected[0];
    const draft = await readEditableNote(path, target);
    const update = {
      noteId: note.id,
      fields: ["First save", note.fields[1].html],
      tags: "日本::雪",
      revision: draft.revision,
    };
    await engine.call("saveNote", update);
    const saved = await readEditableNote(path, target);
    assert.equal(saved.fields[0].html, update.fields[0]);
    assert.notEqual(saved.revision, draft.revision);
    await assert.rejects(
      engine.call("saveNote", { ...update, fields: ["Stale", "Draft"] }),
      /changed in the collection/,
    );
    assert.deepEqual(await readEditableNote(path, target), saved);
    await assert.rejects(readEditableNote(path, { cardId: 1 }), /card no longer exists/);
    await assert.rejects(readEditableNote(path, { noteId: 1 }), /note no longer exists/);
  } finally {
    engine.close();
    await engine.closed;
  }
});
