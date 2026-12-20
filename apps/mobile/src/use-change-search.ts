import { useAsyncRead } from "@orbit/react-hooks";
import { parseChangeQuery, compileChangeFilter } from "@orbit/contracts/change-query";
import { study, message } from "./collection";

import { category, type Match } from "./history-window";
async function changeSearch(query: string): Promise<Match> {
  const tree = parseChangeQuery(query);
  if (!tree) {
    const needle = query.toLowerCase();
    return (e) =>
      [e.title, e.deck, e.field, e.before, e.after, e.source, category(e)].some((s) =>
        s?.toLowerCase().includes(needle),
      );
  }
  const lookups = new Map<string, Set<string>>();
  const match = compileChangeFilter<string>(tree, (expression) => {
    if (!lookups.has(expression)) lookups.set(expression, new Set());
    return lookups.get(expression)!;
  });
  for (const [expression, ids] of lookups) {
    for (const id of await study.matchingCards(expression)) ids.add(id);
  }
  return (e, steps) => match({ ...e, origin: e.source }, category(e), steps, e.id);
}
export function useChangeSearch(text: string): { match?: Match; error?: string } {
  const query = text.trim();
  const { data: match, error } = useAsyncRead(changeSearch, query, undefined, {
    enabled: !!query,
    delayMs: 140,
  });
  return { match, error: error === undefined ? undefined : message(error) };
}
