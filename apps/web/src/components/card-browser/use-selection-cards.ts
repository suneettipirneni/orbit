import { useAsyncRead } from "@orbit/react-hooks";
import { request } from "../../lib/api";
import type { BrowserMode } from "./use-card-search";

async function resolve([ids]: readonly [Set<number>, number], signal: AbortSignal) {
  const result = await request("browserSelection", { noteIds: [...ids] }, signal);
  return { cards: new Set(result.cardIds), first: result.firstCardIds };
}

interface SelectionCards {
  /** Cards in the current selection. */
  cards?: Set<number>;
  /** First group of selected card identifiers. */
  first?: number[];
  /** Failure to report for the current operation. */
  error?: string;
}

export function useSelectionCards(
  mode: BrowserMode,
  ids: Set<number>,
  revision: number,
): SelectionCards {
  const { data, error } = useAsyncRead(resolve, [ids, revision] as const, undefined, {
    enabled: mode === "notes" && ids.size > 0,
  });
  return mode === "cards" ? { cards: ids } : (data ?? { error });
}
