import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { readEditorNotetype } from "@orbit/anki-renderer/node/template";
import type { CreationOptions, EditTarget } from "@orbit/contracts";
import { addingDefaults } from "./adding-defaults.ts";
import { regularDecks } from "./regular-decks.ts";
import { editorFields } from "./editor-fields.ts";
import { noteRevision, readEditorSource } from "./editor-source.ts";

const alphabet =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!#$%&()*+,-./:;<=>?@[]^_`{|}~";

function newGuid() {
  let bits = randomBytes(8).readBigUInt64BE();
  let guid = "";
  do {
    guid = alphabet[Number(bits % 91n)] + guid;
    bits /= 91n;
  } while (bits);
  return guid;
}

function pinnedSources(db: DatabaseSync, previous: Record<string, string>) {
  const fields = new Map<number, string[]>();
  if (!Object.keys(previous).length) return fields;
  const rows = db
    .prepare(
      "SELECT mid,flds FROM notes JOIN json_each(?) AS prior ON guid=prior.value AND mid=CAST(prior.key AS INTEGER)",
    )
    .iterate(JSON.stringify(previous));
  for (const row of rows) fields.set(Number(row.mid), String(row.flds).split("\u001f"));
  return fields;
}

export function readCreationOptions(
  path: string,
  previous: Record<string, string> = {},
  target?: EditTarget,
): Promise<CreationOptions> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const defaults = addingDefaults(db);
    const prior = pinnedSources(db, previous);
    const models = defaults.models.map(({ id }) => {
      const model = readEditorNotetype(db, path, id);
      const sticky = prior.get(id);
      return {
        id,
        name: model.name,
        cloze: model.cloze,
        ...(model.occlusionFields && { occlusionFields: model.occlusionFields }),
        imageOcclusion: model.imageOcclusion,
        fields: editorFields(model, (i, pinned) => (pinned ? (sticky?.[i] ?? "") : "")),
        templates: model.templates,
      };
    });
    const options: CreationOptions = {
      guid: newGuid(),
      deckId: defaults.deckId,
      modelId: defaults.typeId,
      decks: regularDecks(db),
      models,
    };
    if (!target) return options;
    const note = readEditorSource(db, target);
    const model = models.find((m) => m.id === note.modelId);
    if (!model) throw Error("This note type is no longer in the collection.");
    const byCard = "cardId" in target;
    const card = db
      .prepare(
        "SELECT coalesce(nullif(odid,0),did) AS home FROM cards WHERE " +
          (byCard ? "id=?" : "nid=? ORDER BY ord,id LIMIT 1"),
      )
      .get(byCard ? target.cardId : note.id);
    return {
      ...options,
      deckId: card ? Number(card.home) : defaults.deckId,
      modelId: note.modelId,
      copy: {
        noteId: note.id,
        revision: noteRevision(
          note,
          model.fields.map((f) => f.name),
        ),
        values: note.values,
        tags: note.tags,
      },
    };
  });
}
