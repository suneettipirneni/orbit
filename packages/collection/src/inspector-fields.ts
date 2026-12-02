import type { DatabaseSync } from "node:sqlite";
import { fieldTextWithMedia } from "@orbit/anki-renderer/node/field-text";
import { readEditorNotetype } from "@orbit/anki-renderer/node/template";
import { readEditorSource } from "./editor-source.ts";

export function readInspectorFields(db: DatabaseSync, path: string, noteId: number) {
  const note = readEditorSource(db, { noteId });
  const model = readEditorNotetype(db, path, note.modelId);
  const fields = model.fields.map((field, ordinal) => {
    const value = note.values[ordinal];
    if (value === undefined) throw Error("This note is missing fields from its note type.");
    return { name: String(field.name), value: fieldTextWithMedia(value) };
  });
  return { model, fields, tags: note.tags };
}
