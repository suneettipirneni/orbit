import type { CoreCollection } from "@orbit/anki-core";
import type { CardScope, CardSort, Commands } from "@orbit/contracts";

const scopeTerms: Record<CardScope, string> = {
  all: "",
  due: "is:due",
  new: "is:new",
  buried: "is:buried",
  suspended: "is:suspended",
  marked: "tag:re:^marked$",
};
const columns: Record<string, string> = {
  due: "cardDue",
  deck: "deck",
  noteType: "note",
  template: "template",
  intervalDays: "cardIvl",
  reviews: "cardReps",
  lapses: "cardLapses",
  tags: "noteTags",
};
type Search = Pick<Commands["browserMatchIds"]["input"], "query" | "scope" | "mode">;
export function searchString(core: CoreCollection, query: string, scope: CardScope) {
  const terms = [query.trim(), scopeTerms[scope]]
    .filter(Boolean)
    .map((parsableText) => ({ parsableText }));
  const node = terms.length === 1 ? terms[0] : { group: { nodes: terms, joiner: "AND" } };
  return terms.length ? core.invoke<{ val: string }>("BuildSearchString", node).val : "";
}
export function findIds(
  core: CoreCollection,
  { query, scope, mode }: Search,
  order?: { sort?: CardSort; dueOrder?: "asc" | "desc" },
) {
  const search = searchString(core, query, scope);
  const column = order?.sort?.column ?? (order?.dueOrder ? "due" : undefined);
  const sort = column
    ? {
        builtin: {
          column: columns[column] ?? column,
          reverse: (order?.sort?.direction ?? order?.dueOrder) === "desc",
        },
      }
    : order
      ? { custom: mode === "notes" ? "n.id desc" : "c.id desc" }
      : { none: {} };
  return core
    .invoke<{ ids: string[] }>(mode === "notes" ? "SearchNotes" : "SearchCards", {
      search,
      order: sort,
    })
    .ids.map(Number);
}
export function pageResults<T>(
  ids: number[],
  page: number,
  pageSize: number,
  describe: (id: number) => T,
) {
  const current = Math.max(0, Math.min(page, Math.max(0, Math.ceil(ids.length / pageSize) - 1)));
  return {
    rows: ids.slice(current * pageSize, (current + 1) * pageSize).map(describe),
    total: ids.length,
    page: current,
    pageSize,
  };
}
