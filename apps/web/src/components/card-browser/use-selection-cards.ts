import { useEffect, useState } from "react";
import { request } from "../../lib/api";
import type { BrowserMode } from "./use-card-search";

interface SelectionCards {
  cards?: Set<number>;
  first?: number[];
  error?: string;
}

export function useSelectionCards(
  mode: BrowserMode,
  ids: Set<number>,
  revision: number,
): SelectionCards {
  const [resolved, setResolved] = useState<
    SelectionCards & {
      ids: Set<number>;
      revision: number;
    }
  >();
  useEffect(() => {
    if (mode !== "notes" || !ids.size) return;
    let current = true;
    request("browserSelection", { noteIds: [...ids] }).then(
      (result) => {
        if (current)
          setResolved({
            ids,
            revision,
            cards: new Set(result.cardIds),
            first: result.firstCardIds,
          });
      },
      (error: Error) => {
        if (current) setResolved({ ids, revision, error: error.message });
      },
    );
    return () => {
      current = false;
    };
  }, [mode, ids, revision]);
  if (mode === "cards") return { cards: ids };
  return resolved?.ids === ids && resolved.revision === revision ? resolved : {};
}
