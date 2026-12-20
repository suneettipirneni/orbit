import { useLatestRequest } from "@orbit/react-hooks";
import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { useState } from "react";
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

  const { query, scope, mode, sort } = search;
  const column = sort?.column;
  const direction = sort?.direction;
  const pending = useLatestRequest(
    JSON.stringify([enabled, query, scope, mode, column, direction, pageSize]),
  );
  useEventListener(
    "window",
    "orbit:previewLocation",
    (event) => {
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
      const signal = pending.begin();
      async function locate() {
        const [ids, id] = await Promise.all([
          request(
            "browserMatchIds",
            {
              mode,
              query,
              scope,
              order: { sort: column && direction ? { column, direction } : undefined },
            },
            signal,
          ),
          mode === "notes"
            ? request("cardInfo", { cardId: location.cardId }, signal).then((card) => card.noteId)
            : location.cardId,
        ]);
        if (signal.aborted) return;
        const index = ids.indexOf(id);
        if (index < 0) return;
        select(id, Math.floor(index / pageSize));
        setError(undefined);
      }
      void locate().catch((reason: Error) => {
        if (!signal.aborted) setError(reason.message);
      });
    },
    { enabled },
  );
  return error;
}
