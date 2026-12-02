import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { EditTarget } from "@orbit/contracts";

export function noteTags(value: string) {
  return value.split(/[ \u3000]+/u).filter(Boolean);
}

export function readEditorSource(db: DatabaseSync, target: EditTarget) {
  const byCard = "cardId" in target;
  const row = db
    .prepare(
      "SELECT id,guid,mid,flds,tags FROM notes WHERE id=" +
        (byCard ? "(SELECT nid FROM cards WHERE id=?)" : "?"),
    )
    .get(byCard ? target.cardId : target.noteId);
  if (!row) throw Error(byCard ? "This card no longer exists." : "This note no longer exists.");
  return {
    id: Number(row.id),
    guid: String(row.guid),
    modelId: Number(row.mid),
    values: String(row.flds).split("\u001f"),
    tags: noteTags(String(row.tags)),
  };
}

// Anki sorts these strings by Unicode scalar value.
export function scalarOrder(a: string, b: string) {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

export function noteRevision(note: ReturnType<typeof readEditorSource>, names: string[]) {
  if (note.values.length < names.length)
    throw Error("This note is missing fields from its note type.");
  return createHash("sha256")
    .update(
      JSON.stringify([
        note.guid,
        note.modelId,
        names.map((name, i) => [name, note.values[i]]),
        note.tags.toSorted(scalarOrder),
      ]),
    )
    .digest("hex");
}
