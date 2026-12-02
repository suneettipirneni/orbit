import type { TagSelection, BrowserSelection } from "@orbit/contracts";
import { withReadOnlyCollection } from "./read-only-collection.ts";

/** A note selection includes every sibling even when only one card matched the search. */
export function readBrowserSelection(path: string, selection: TagSelection): BrowserSelection {
  const byCard = "cardIds" in selection;
  const ids = [...new Set(byCard ? selection.cardIds : selection.noteIds)];
  return withReadOnlyCollection(path, (db) => {
    const requested = "SELECT value FROM json_each(?)";
    const table = byCard ? "cards" : "notes";
    const argument = JSON.stringify(ids);
    const matched = db
      .prepare(`SELECT count(*) AS n FROM ${table} WHERE id IN (${requested})`)
      .get(argument);
    if (matched?.n !== ids.length) throw Error("The selection changed. Select the rows again.");
    const notes = byCard ? `SELECT nid FROM cards WHERE id IN (${requested})` : requested;
    const rows = db.prepare(`SELECT n.id AS nid, c.id AS cid FROM notes n
      LEFT JOIN cards c ON c.nid=n.id WHERE n.id IN (${notes}) ORDER BY n.id,c.ord,c.id`);
    const result: BrowserSelection = { noteIds: [], cardIds: [], firstCardIds: [] };
    for (const row of rows.iterate(argument)) {
      const note = Number(row.nid);
      if (result.noteIds.at(-1) !== note) {
        result.noteIds.push(note);
        if (row.cid !== null) result.firstCardIds.push(Number(row.cid));
      }
      if (row.cid !== null) result.cardIds.push(Number(row.cid));
    }
    return result;
  });
}
