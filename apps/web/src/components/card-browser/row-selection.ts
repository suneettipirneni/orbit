import type { CardSearch } from "./use-card-search";
import type { CardBatch } from "./use-card-batch";
import { request } from "../../lib/api";

export async function checkBrowserRow(
  batch: CardBatch,
  search: CardSearch,
  rows: { id: number }[],
  index: number,
  extend: boolean,
) {
  const targetId = rows[index]?.id;
  if (batch.saving || targetId === undefined) return;
  const checked = !batch.ids.has(targetId);
  const anchor = extend ? batch.anchor : undefined;
  if (anchor === undefined) {
    batch.dispatch({ type: "check", ids: [targetId], checked, anchor: targetId });
    return;
  }
  const start = rows.findIndex((row) => row.id === anchor);
  if (start >= 0) {
    const ids = rows.slice(Math.min(start, index), Math.max(start, index) + 1).map((row) => row.id);
    batch.dispatch({ type: "check", ids, checked, anchor });
    return;
  }
  batch.dispatch({ type: "submit" });
  try {
    const { mode, query, scope, sort } = search;
    const ids = await request("browserRowRange", {
      mode,
      query,
      scope,
      sort,
      anchorId: anchor,
      targetId,
    });
    batch.dispatch({ type: "rangeReady", ids, checked, anchor });
  } catch (error) {
    batch.dispatch({
      type: "failed",
      message: error instanceof Error ? error.message : "Could not select the range.",
    });
  }
}
