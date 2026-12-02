import { useEffect, useState } from "react";
import type { PreviewSearch } from "@orbit/contracts";
import { request } from "../../lib/api";

/** Keep an existing browser preview on the inspected row without opening or focusing it. */
export function usePreviewFollow(enabled: boolean, id: number | undefined, search: PreviewSearch) {
  const [error, setError] = useState<string>();
  const { query, scope, mode, sort } = search;
  const column = sort?.column;
  const direction = sort?.direction;
  useEffect(() => {
    if (!enabled || !id) return;
    let current = true;
    async function follow() {
      const cardId =
        mode === "notes" ? (await request("noteDetails", { noteId: id! })).cards[0]?.id : id;
      if (!current || !cardId) return;
      await request("previewCard", {
        cardId,
        follow: true,
        search: {
          query,
          scope,
          mode,
          sort: column && direction ? { column, direction } : undefined,
        },
      });
      if (current) setError(undefined);
    }
    void follow().catch((reason: Error) => {
      if (current) setError(reason.message);
    });
    return () => {
      current = false;
    };
  }, [enabled, id, query, scope, mode, column, direction]);
  return error;
}
