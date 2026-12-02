import { tmpdir } from "node:os";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import type { NoteDetails } from "@orbit/contracts";
import { readInspectorFields } from "./inspector-fields.ts";

import { cardState } from "./card-state.ts";

export function readNoteDetails(
  path: string,
  noteId: number,
  missingDeck = "[no deck]",
): Promise<NoteDetails> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const { model, fields, tags } = readInspectorFields(db, path, noteId);
    const rows = db
      .prepare(`SELECT c.id, c.ord, c.flags, c.queue, c.type, c.ivl, c.reps, c.lapses, d.name AS deck
      FROM cards c LEFT JOIN decks d ON d.id=c.did WHERE c.nid=? ORDER BY c.ord,c.id`)
      .all(noteId);
    const cards = rows.map((row) => {
      const ordinal = Number(row.ord);
      const template = model.cloze ? "Cloze " + (ordinal + 1) : model.templates[ordinal]?.name;
      if (template === undefined) throw Error("This card template no longer exists.");
      const queue = Number(row.queue);
      return {
        id: Number(row.id),
        flag: Number(row.flags) & 7,
        intervalDays: Number(row.ivl),
        reviews: Number(row.reps),
        lapses: Number(row.lapses),
        noteType: model.name,
        template,
        deck: String(row.deck ?? missingDeck).replaceAll("\u001f", "::"),
        state: cardState(queue, Number(row.type)),
      };
    });
    return { fields, tags, cards };
  });
}
