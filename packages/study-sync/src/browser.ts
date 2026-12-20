import type { CollectionField } from "@orbit/contracts/search";

export interface CardBrowserHost {
  /** Loads suggestions matching a browser filter. */
  filterValues(field: CollectionField): Promise<string[]>;
  /** Opens the card search view. */
  openCardSearch(text: string, scope: string, deck: string | null): Promise<string>;
  /** Loads a page of cards matching the browser query. */
  readCardPage(
    token: string | null,
    offset: number,
    before: string | null,
    limit: number,
  ): Promise<string>;
  /** Dismisses the active search. */
  endSearch(token: string): Promise<void>;
}

export type CardRow = { id: string; deck: string; title: string; marked: boolean; queue: number };
type StoredRow = Omit<CardRow, "marked"> & { tags: string };
type Cursor = { token: string | null; offset: number; before: string | null; total: number };
export type CardPage = { total: number; rows: CardRow[]; cursor?: Cursor };
const pageSize = 60;

// Keep IDs as decimal strings. The default list pages by primary key.
// Filtered searches retain a snapshot of matching IDs with the owner so
// neither a large result set nor SQL crosses the host boundary.
export function createCardBrowser(host: CardBrowserHost) {
  async function close({ token }: Cursor) {
    if (token !== null) await host.endSearch(token);
  }
  async function next(cursor: Cursor, limit = pageSize): Promise<CardPage> {
    const { token, offset, before } = cursor;
    try {
      const batch: { rows: StoredRow[]; total?: number; consumed: number } = JSON.parse(
        await host.readCardPage(token, offset, before, limit),
      );
      const total = batch.total ?? cursor.total;
      const rows = batch.rows.map(({ id, deck, title, tags, queue }) => ({
        id,
        deck: deck.replaceAll("\x1f", " › "),
        title: title || "Untitled card",
        marked: tags.toLowerCase().split(" ").includes("marked"),
        queue,
      }));
      // A deleted match may consume a snapshot ID without yielding a row.
      const position = offset + batch.consumed;
      const last = rows.at(-1)?.id;
      if (position < total && batch.consumed > 0 && (token || last)) {
        return {
          rows,
          total,
          cursor: { token, offset: position, total, before: token ? null : last! },
        };
      }
      await close(cursor);
      return { rows, total };
    } catch (error) {
      await close(cursor).catch(() => {});
      throw error;
    }
  }
  async function browse(text: string, scope: string, deck: string | null, limit = pageSize) {
    const search: { token: string | null; total: number } =
      text || scope || deck !== null
        ? JSON.parse(await host.openCardSearch(text, scope, deck))
        : { token: null, total: 0 };
    return next({ ...search, offset: 0, before: null }, limit);
  }
  // Each row requires native HTML stripping and JSON transport. Ask only
  // for the visible preview, even when the search has thousands of matches.
  async function preview(text: string, deck: string | null, limit = pageSize) {
    const page = await browse(text, "", deck, limit);
    if (page.cursor) await close(page.cursor);
    return { rows: page.rows, total: page.total };
  }
  async function filterValues(field: CollectionField) {
    const names = new Map<string, string>();
    for (const raw of await host.filterValues(field)) {
      let name = field === "deck" ? raw.replaceAll("\x1f", "::") : raw;
      names.set(name.toLowerCase(), name);
      // A parent tag is searchable even if only its descendants exist.
      if (field === "tag") {
        while (name.includes("::")) {
          name = name.slice(0, name.lastIndexOf("::"));
          names.set(name.toLowerCase(), name);
        }
      }
    }
    return Array.from(names.values()).sort(new Intl.Collator(undefined, { numeric: true }).compare);
  }
  return { browse, next, close, preview, filterValues };
}
