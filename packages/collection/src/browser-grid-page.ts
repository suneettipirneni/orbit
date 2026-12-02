import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type { BrowserPage } from "@orbit/contracts";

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
