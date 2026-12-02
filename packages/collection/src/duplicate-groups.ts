import { tmpdir } from "node:os";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { fieldTextWithMedia } from "@orbit/anki-renderer/node/field-text";
import type { DuplicateGroup } from "@orbit/contracts";
import { orderedNames } from "./ordered-names.ts";
import { tagCaseFold } from "./tag-case-fold.ts";

export function duplicateFields(path: string) {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const names = new Set(
      db
        .prepare("SELECT name FROM fields ORDER BY ntid, ord")
        .all()
        .map((row) => String(row.name)),
    );
    return orderedNames(
      Array.from(names, (name) => ({ name })),
      tagCaseFold,
    ).map((field) => field.name);
  });
}

export function duplicateGroups(path: string, field: string, noteIds?: number[]) {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const fields = db.prepare("SELECT ntid, ord, name FROM fields ORDER BY ntid, ord").all();
    if (!fields.some((row) => row.name === field))
      throw Error("Choose a field from an existing note type.");
    const ordinals = new Map<number, number>();
    const key = field.toLowerCase();
    for (const row of fields) {
      if (String(row.name).toLowerCase() === key && !ordinals.has(Number(row.ntid)))
        ordinals.set(Number(row.ntid), Number(row.ord));
    }

    const query = db.prepare(`SELECT id, mid, flds FROM notes
      WHERE mid IN (SELECT value FROM json_each(?))
      AND EXISTS (SELECT 1 FROM cards WHERE nid = notes.id)
      ${noteIds ? "AND id IN (SELECT value FROM json_each(?))" : ""}
      ORDER BY id`);
    const seen = new Map<string, number | number[]>();
    const groups: DuplicateGroup[] = [];
    const bindings = [JSON.stringify([...ordinals.keys()])];
    if (noteIds) bindings.push(JSON.stringify(noteIds));
    for (const row of query.iterate(...bindings)) {
      const ordinal = ordinals.get(Number(row.mid))!;
      const value = fieldTextWithMedia(
        String(row.flds).split("\u001f", ordinal + 1)[ordinal] ?? "",
      );
      if (!value) continue;
      const noteId = Number(row.id);
      const previous = seen.get(value);
      if (previous === undefined) seen.set(value, noteId);
      else if (typeof previous === "number") {
        // Anki lists a group when its second matching note appears.
        const notes = [previous, noteId];
        groups.push({ value, notes });
        seen.set(value, notes);
      } else previous.push(noteId);
    }
    return groups;
  });
}
