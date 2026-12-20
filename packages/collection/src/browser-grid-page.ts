import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type { BrowserPage } from "@orbit/contracts";

// Both queries alias the displayed card as c. For a note this is the first
// sibling, even when a different sibling matched the search.
const cardData = "iif(json_valid(c.data), c.data, '{}')";
export const gridScheduleColumns = `coalesce(json_extract(${cardData}, '$.pos'),
    CASE WHEN c.type = 0 THEN c.due END) AS originalPosition,
  json_extract(${cardData}, '$.d') AS difficulty,
  json_extract(${cardData}, '$.s') AS stability`;

export function gridSchedule({
  originalPosition,
  difficulty,
  stability,
}: Record<string, SQLOutputValue>) {
  // FSRS memory state is meaningful only when both values are present.
  const memory = typeof difficulty === "number" && typeof stability === "number";
  return {
    originalPosition: originalPosition === null ? null : Number(originalPosition),
    difficulty: memory ? difficulty : null,
    stability: memory ? stability : null,
  };
}

export async function readBrowserGridPage<P extends BrowserPage<{ id: number }>, R>(
  path: string,
  sql: string,
  search: () => Promise<P>,
  merge: (row: P["rows"][number], fields: Record<string, SQLOutputValue>, page: P) => R,
): Promise<BrowserPage<R>> {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    const version = db.prepare("PRAGMA data_version");
    const metadata = db.prepare(sql);
    // Anki sorts can write temporary tables. Only a commit to the collection
    // itself can make the rendered search results and these columns disagree.
    for (let attempt = 0; attempt < 2; attempt++) {
      const before = version.get()!.data_version;
      const page = await search();
      const ids = page.rows.map((row) => row.id);
      const values = new Map(metadata.all(JSON.stringify(ids)).map((row) => [row.id, row]));
      if (before !== version.get()!.data_version || values.size !== ids.length) continue;
      return {
        page: page.page,
        pageSize: page.pageSize,
        total: page.total,
        rows: page.rows.map((row) => merge(row, values.get(row.id)!, page)),
      };
    }
    throw Error("The collection changed while loading browser rows. Run the search again.");
  } finally {
    db.close();
  }
}
