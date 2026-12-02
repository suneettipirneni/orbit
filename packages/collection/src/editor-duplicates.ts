import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { fieldTextWithMedia } from "@orbit/anki-renderer/node/field-text";
import type { Commands } from "@orbit/contracts";
import { collectionSettings } from "./adding-defaults.ts";
import { scalarOrder } from "./editor-source.ts";
import { readInspectorFields } from "./inspector-fields.ts";

type Duplicates = Commands["editorDuplicates"];

export function readEditorDuplicates(
  path: string,
  input: Duplicates["input"],
  missingDeck = "[no deck]",
): Promise<Duplicates["output"]> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    if (!db.prepare("SELECT 1 FROM notetypes WHERE id=?").get(input.modelId))
      throw Error("This note type no longer exists.");
    const normalize = collectionSettings(db).value("normalize_note_text") !== "false";
    const first = fieldTextWithMedia(
      normalize ? input.firstField.normalize("NFC") : input.firstField,
    );
    const checksum = createHash("sha1").update(first).digest().readUInt32BE();
    const candidates = db.prepare(
      "SELECT id, flds FROM notes WHERE csum=? AND mid=? AND id!=? ORDER BY id",
    );
    let total = 0;
    let id = 0;
    for (const row of candidates.iterate(checksum, input.modelId, input.noteId ?? 0)) {
      // Anki's four-byte checksum narrows the search. The field itself decides the match.
      if (fieldTextWithMedia(String(row.flds).split("\u001f", 1)[0]) !== first) continue;
      if (total <= input.index) id = Number(row.id);
      total++;
    }
    if (!total) return { total, index: 0, match: null };
    const { fields, tags } = readInspectorFields(db, path, id);
    const cards = db
      .prepare(`SELECT d.name FROM cards c
      LEFT JOIN decks d ON d.id=CASE WHEN c.odid!=0 THEN c.odid ELSE c.did END WHERE c.nid=?`)
      .all(id);
    const decks = [
      ...new Set(cards.map((row) => String(row.name ?? missingDeck).replaceAll("\u001f", "::"))),
    ].sort(scalarOrder);
    return { total, index: Math.min(input.index, total - 1), match: { id, fields, tags, decks } };
  });
}
