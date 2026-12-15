// Prepare the same set of ordinary edits before launching each owner.
// Reading the draft and typing the answer belong outside the save timer.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import type { NoteChanges } from "@orbit/contracts";
import { noteRevision } from "../../../../packages/collection/src/editor-source.ts";
import { noteCommands } from "../../../../packages/collection/src/native/editor/notes.ts";

export function drafts(path: string, count: number) {
  using db = openCollection(path);
  const notes = db.query("SELECT id,guid,mid,flds FROM notes ORDER BY id LIMIT ?", [count]);
  assert.equal(notes.length, count);
  const { vals } = db.invoke<{ vals: string[] }>("GetFieldNames", { ntid: notes[0][2] });
  return notes.map(([id, guid, mid, fields], i) => {
    const values = String(fields).split("\x1f");
    const note = { id: Number(id), guid: String(guid), modelId: Number(mid), values, tags: [] };
    return {
      commandId: randomBytes(16).toString("hex"),
      noteId: note.id,
      revision: noteRevision(note, vals),
      fields: [values[0], "Revised observation " + i],
      tags: "",
    } satisfies NoteChanges;
  });
}

export type Draft = ReturnType<typeof drafts>[number];

export function verifySaved(db: CoreCollection, edits: Draft[], receipts: boolean) {
  // Read the closed and reopened collection. An IPC reply alone cannot
  // prove that either the fields or the retry ticket survived restart.
  const stored = db.query("SELECT id,flds FROM notes ORDER BY id LIMIT ?", [edits.length]);
  assert.deepEqual(
    stored,
    edits.map((edit) => [edit.noteId, edit.fields.join("\x1f")]),
  );
  const commands = noteCommands(db);
  for (const edit of edits) assert.equal(commands.saveNoteResult(edit), receipts);
}
