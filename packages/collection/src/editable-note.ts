import { readEditorSource, noteRevision, scalarOrder } from "./editor-source.ts";
import { editorFields } from "./editor-fields.ts";
import { tmpdir } from "node:os";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { readEditorNotetype } from "@orbit/anki-renderer/node/template";
import type { EditTarget, EditableNote } from "@orbit/contracts";

export function readEditableNote(
  path: string,
  target: EditTarget,
  missingDeck = "[no deck]",
): Promise<EditableNote> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const byCard = "cardId" in target;
    const note = readEditorSource(db, target);
    const { modelId, tags } = note;
    const model = readEditorNotetype(db, path, modelId);
    const siblings = db
      .prepare(
        "SELECT c.id,c.ord,d.name AS deck FROM cards c LEFT JOIN decks d ON d.id=c.did WHERE c.nid=? ORDER BY c.ord,c.id",
      )
      .all(note.id);
    const card = byCard ? siblings.find((row) => row.id === target.cardId) : siblings[0];
    const deckName = (name: unknown) => String(name ?? missingDeck).replaceAll("\u001f", "::");
    const fields = editorFields(model, (ordinal) => note.values[ordinal]);
    const revision = noteRevision(
      note,
      fields.map((field) => field.name),
    );
    return {
      id: Number(note.id),
      modelId,
      noteType: model.name,
      templates: model.templates,
      cloze: model.cloze,
      ...(model.occlusionFields && { occlusionFields: model.occlusionFields }),
      cardId: card ? Number(card.id) : null,
      ordinal: Number(card?.ord ?? 0),
      cardCount: siblings.length,
      deck: byCard
        ? deckName(card?.deck)
        : [...new Set(siblings.map((row) => deckName(row.deck)))].sort(scalarOrder).join(", ") ||
          "No cards",
      fields,
      tags,
      revision,
    };
  });
}
