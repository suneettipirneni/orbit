import { request } from "../../lib/api";
import type { CardSearch } from "./use-card-search";

/** Convert identities, then intersect with the destination search in its own sort order. */
export async function resolveModeSelection(
  from: CardSearch["mode"],
  search: CardSearch,
  checked: number[],
  current: number | undefined,
  pageSize: number,
  signal: AbortSignal,
) {
  const convert = async (ids: number[]) => {
    if (!ids.length) return [];
    const selection = await request(
      "browserSelection",
      from === "cards" ? { cardIds: ids } : { noteIds: ids },
      signal,
    );
    return search.mode === "cards" ? selection.cardIds : selection.noteIds;
  };
  const [matches, converted, inspected] = await Promise.all([
    request(
      "browserMatchIds",
      {
        mode: search.mode,
        query: search.query,
        scope: search.scope,
        order: { sort: search.sort },
      },
      signal,
    ),
    convert(checked),
    convert(current === undefined ? [] : [current]),
  ]);
  const selected = new Set(converted);
  const candidates = new Set(inspected);
  const ids = matches.filter((id) => selected.has(id));
  const selectedId = matches.find((id) => candidates.has(id));
  const index = selectedId === undefined ? 0 : matches.indexOf(selectedId);
  return { ids, selectedId, search: { ...search, page: Math.floor(index / pageSize) } };
}
