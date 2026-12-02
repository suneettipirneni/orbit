import { tmpdir } from "node:os";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import type { CardFields, StudyClock } from "@orbit/contracts";
import { cardScheduleReader } from "./card-due.ts";
import { readInspectorFields } from "./inspector-fields.ts";

export function readCardFields(
  path: string,
  cardId: number,
  clock: StudyClock,
): Promise<CardFields> {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const { row, dueDate, duePosition } = cardScheduleReader(db)(cardId, clock);
    const { model, fields, tags } = readInspectorFields(db, path, Number(row.nid));
    if (!model.templates[model.cloze ? 0 : Number(row.ord)])
      throw Error("This card template no longer exists.");
    return { fields, tags, dueDate, duePosition };
  });
}
