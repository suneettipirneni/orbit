import { tmpdir } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { readEditorNotetype } from "@orbit/anki-renderer/node/template";
import type { FieldDefinition, FieldSettings, TemplateLayout } from "@orbit/contracts";

// Anki constructs new fields from the stock Basic type, even after Basic is customized.
const defaults: FieldSettings = {
  font: "Arial",
  size: 20,
  description: "",
  rtl: false,
  sticky: false,
  plainText: false,
  collapsed: false,
  excludeFromSearch: false,
};

function countNotes(db: DatabaseSync, modelId: number) {
  return Number(db.prepare("SELECT count(*) AS total FROM notes WHERE mid=?").get(modelId)!.total);
}

export function readFieldDefinition(path: string, modelId: number): Promise<FieldDefinition> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const { name, sortIndex, revision, fields } = readEditorNotetype(db, path, modelId);
    return {
      modelId,
      name,
      revision,
      sortIndex,
      notes: countNotes(db, modelId),
      defaults: { ...defaults },
      fields: fields.map((f) => ({
        source: Number(f.ord),
        name: String(f.name),
        required: f.preventDeletion,
        font: f.font,
        size: f.size,
        description: f.description,
        rtl: f.rtl,
        sticky: f.sticky,
        plainText: f.plainText,
        collapsed: f.collapsed,
        excludeFromSearch: f.excludeFromSearch,
      })),
    };
  });
}

export function readTemplateLayout(path: string, modelId: number): Promise<TemplateLayout> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const { fields, templates, css, cloze, revision } = readEditorNotetype(db, path, modelId);
    const counts = templates.map(() => 0);
    for (const row of db
      .prepare(
        "SELECT c.ord,count(*) AS total FROM cards c JOIN notes n ON n.id=c.nid WHERE n.mid=? GROUP BY c.ord",
      )
      .iterate(modelId)) {
      const index = cloze ? 0 : Number(row.ord);
      if (index < counts.length) counts[index] += Number(row.total);
    }
    return {
      fields: fields.map((f) => String(f.name)),
      templates,
      css,
      cloze,
      revision,
      cardCounts: counts,
      notes: countNotes(db, modelId),
    };
  });
}
