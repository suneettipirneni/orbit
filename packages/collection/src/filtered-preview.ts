import type { FilteredPreview, FilteredPreviewSource } from "@orbit/contracts";
import { cardScheduleReader } from "./card-due.ts";
import { noteTags } from "./editor-source.ts";
import { withReadOnlyCollection } from "./read-only-collection.ts";

export function readFilteredPreview(path: string, source: FilteredPreviewSource): FilteredPreview {
  return withReadOnlyCollection(path, (db) => {
    const read = cardScheduleReader(db);
    const rows = source.rows.map((face) => {
      const { row, dueDate, duePosition } = read(face.id, source.clock);
      return {
        ...face,
        deck: String(row.home).replaceAll("\u001f", "::"),
        tags: noteTags(String(row.tags)),
        interval: Number(row.ivl),
        dueDate,
        duePosition,
      };
    });
    return { total: source.total, rows };
  });
}
