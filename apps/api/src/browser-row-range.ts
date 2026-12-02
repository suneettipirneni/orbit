import {
  cardSortColumns,
  noteSortColumns,
  type Call,
  type CardSort,
  type Commands,
} from "@orbit/contracts";

export function validBrowserSort(sort: unknown, notes: boolean): sort is CardSort | undefined {
  if (sort === undefined) return true;
  if (!sort || typeof sort !== "object" || !("column" in sort) || !("direction" in sort))
    return false;
  return (
    (sort.direction === "asc" || sort.direction === "desc") &&
    (notes ? noteSortColumns : cardSortColumns).some((key) => key === sort.column)
  );
}

export async function browserRowRange(call: Call, input: Commands["browserRowRange"]["input"]) {
  const { mode, query, scope, sort, anchorId, targetId } = input;
  const ids = await call("browserMatchIds", { mode, query, scope, order: { sort } });
  const anchor = ids.indexOf(anchorId);
  const target = ids.indexOf(targetId);
  if (anchor < 0 || target < 0)
    throw Error("A range endpoint is no longer in this search. Select a row to start a new range.");
  return ids.slice(Math.min(anchor, target), Math.max(anchor, target) + 1);
}
