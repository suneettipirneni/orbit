import type { DeckRow } from "@orbit/contracts";

export type QueueColumn = "new" | "learning" | "review" | "available" | "total";
export type QueueOrder = { column: QueueColumn; direction: "ascending" | "descending" };

function value(deck: DeckRow, column: QueueColumn) {
  return column === "available" ? deck.new + deck.learning + deck.review : deck[column];
}

export function orderQueue(rows: DeckRow[], order: QueueOrder | undefined, flat: boolean) {
  if (!order) return rows;
  const compare = (a: DeckRow, b: DeckRow) =>
    (value(a, order.column) - value(b, order.column)) * (order.direction === "ascending" ? 1 : -1);
  if (flat) return rows.toSorted(compare);

  const branches = new Map<number | null, DeckRow[]>();
  for (const row of rows) {
    const siblings = branches.get(row.parentId);
    if (siblings) siblings.push(row);
    else branches.set(row.parentId, [row]);
  }
  const result: DeckRow[] = [];
  function append(parent: number | null) {
    for (const row of branches.get(parent)?.toSorted(compare) ?? []) {
      result.push(row);
      append(row.id);
    }
  }
  append(null);
  return result;
}
