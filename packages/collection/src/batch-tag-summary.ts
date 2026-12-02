import type { BatchTagSummary, TagSelection } from "@orbit/contracts";
import { orderedNames } from "./ordered-names.ts";
import { withReadOnlyCollection } from "./read-only-collection.ts";
import { tagCaseFold } from "./tag-case-fold.ts";

export function readBatchTagSummary(path: string, selection: TagSelection): BatchTagSummary {
  const cardsSelected = "cardIds" in selection;
  const ids = [...new Set(cardsSelected ? selection.cardIds : selection.noteIds)];
  if (!ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
    throw Error("Select notes or cards to edit tags.");
  // One bound JSON array works for selections larger than SQLite's parameter limit.
  const selected = JSON.stringify(ids);
  const idQuery = "SELECT value FROM json_each(?)";
  return withReadOnlyCollection(path, (db) => {
    const table = cardsSelected ? "cards" : "notes";
    const matched = db
      .prepare(`SELECT count(*) AS total FROM ${table} WHERE id IN (${idQuery})`)
      .get(selected);
    if (matched?.total !== ids.length)
      throw Error(
        cardsSelected
          ? "Some selected cards no longer exist. Clear the selection and try again."
          : "Some selected notes no longer exist. Select the notes again.",
      );
    const noteIds = cardsSelected ? `SELECT nid FROM cards WHERE id IN (${idQuery})` : idQuery;
    const rows = db.prepare(`SELECT n.tags,
      (SELECT count(*) FROM cards WHERE nid=n.id) AS siblings
      FROM notes n WHERE id IN (${noteIds}) ORDER BY id`);
    const counts = new Map<string, number>();
    let notes = 0;
    let cards = 0;
    for (const row of rows.iterate(selected)) {
      notes++;
      cards += Number(row.siblings);
      // Python str.split also recognizes the four ASCII information separators.
      // oxlint-disable-next-line no-control-regex
      for (const tag of String(row.tags).match(/[^\p{White_Space}\u001c-\u001f]+/gu) ?? [])
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const tags = Array.from(counts, ([name, notes]) => ({ name, notes }));
    return { notes, cards, tags: orderedNames(tags, tagCaseFold) };
  });
}
