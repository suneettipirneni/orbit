import type { RowChange } from "./table.ts";

// The sort ends in the primary key, so a row has exactly one position.
// Binary search finds it without running the filter over the whole view.
function position<R>(rows: readonly R[], row: R, compare: (a: R, b: R) => number) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (compare(rows[mid], row) < 0) low = mid + 1;
    else high = mid;
  }
  return low;
}

// Apply a whole transaction to one private copy. Returning the original
// reference skips publication. Undefined asks the resource to reread.
//
// For [A, B] with limit 2, deleting A exposes an unknown third row.
// Rather than retain the entire table for every small window, reread
// only when a visible row leaves a full window or moves past its edge.
export function maintain<R extends object>(
  rows: readonly R[],
  changes: readonly RowChange<R>[],
  accepts: (row: R) => boolean,
  compare: (a: R, b: R) => number,
  limit?: number,
): readonly R[] | undefined {
  let copy: R[] | undefined;
  for (const { before, after } of changes) {
    const current = copy ?? rows;
    const insert = after && accepts(after) ? after : undefined;
    if (before && accepts(before)) {
      const index = position(current, before, compare);
      // A snapshot can already include a delayed notification. Never
      // remove the next row just because it occupies the insertion slot.
      if (index < current.length) {
        if (compare(current[index], before) !== 0) return undefined;
        // Non-ordering edits keep their slot. Splicing twice shifts the
        // entire tail for every row in a large committed batch.
        if (insert && compare(insert, before) === 0) {
          (copy ??= rows.slice())[index] = insert;
          continue;
        }
        if (current.length === limit && (!insert || compare(insert, current[limit - 1]) > 0))
          return undefined;
        (copy ??= rows.slice()).splice(index, 1);
      }
    }
    if (insert) {
      const visible = copy ?? rows;
      const index = position(visible, insert, compare);
      if (index < visible.length && compare(visible[index], insert) === 0) return undefined;
      if (index === limit) continue;
      (copy ??= rows.slice()).splice(index, 0, insert);
      if (limit && copy.length > limit) copy.pop();
    }
  }
  return copy ?? rows;
}
