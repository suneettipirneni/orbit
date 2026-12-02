import { useEffect, useEffectEvent, useState } from "react";
import type { PreviewLocation } from "@orbit/contracts";
import { request } from "../../lib/api";
import type { CardSearch } from "./use-card-search";

/** Reflect preview navigation without focusing the workspace or changing checked rows. */
export function usePreviewLocation(
  enabled: boolean,
  search: CardSearch,
  pageSize: number,
  select: (id: number, page: number) => void,
) {
  const [error, setError] = useState<string>();
  const apply = useEffectEvent(select);
  const { query, scope, mode, sort } = search;
  const column = sort?.column;
  const direction = sort?.direction;
  useEffect(() => {
    if (!enabled) return;
    let generation = 0;
    function receive(event: Event) {
      const location = (event as CustomEvent<PreviewLocation>).detail;
      const origin = location?.search;
      if (
        !origin ||
        origin.query !== query ||
        origin.scope !== scope ||
        (origin.mode ?? "cards") !== mode ||
        origin.sort?.column !== column ||
        origin.sort?.direction !== direction
      )
        return;
      const current = ++generation;
      async function locate() {
        const [ids, id] = await Promise.all([
          request("browserMatchIds", {
            mode,
            query,
            scope,
            order: { sort: column && direction ? { column, direction } : undefined },
          }),
          mode === "notes"
            ? request("cardInfo", { cardId: location.cardId }).then((card) => card.noteId)
            : location.cardId,
        ]);
        if (current !== generation) return;
        const index = ids.indexOf(id);
        if (index < 0) return;
        apply(id, Math.floor(index / pageSize));
        setError(undefined);
      }
      void locate().catch((reason: Error) => {
        if (current === generation) setError(reason.message);
      });
    }
    window.addEventListener("orbit:previewLocation", receive);
    return () => {
      generation++;
      window.removeEventListener("orbit:previewLocation", receive);
    };
  }, [enabled, query, scope, mode, column, direction, pageSize]);
  return error;
}
