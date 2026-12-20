import { useEffect, useState } from "react";
import type { PreviewSearch } from "@orbit/contracts";
import { request } from "../../lib/api";

declare global {
  interface Window {
    /** Native bridge for preview open. */
    orbitPreviewOpen?: () => boolean;
  }
}

/** Keep an existing browser preview on the inspected row without opening or focusing it. */
export function usePreviewFollow(enabled: boolean, id: number | undefined, search: PreviewSearch) {
  const [error, setError] = useState<string>();
  const { query, scope, mode, sort } = search;
  const column = sort?.column;
  const direction = sort?.direction;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    if (!enabled || !id || !window.orbitPreviewOpen?.()) return;
    async function follow() {
      const cardId =
        mode === "notes"
          ? (await request("noteDetails", { noteId: id! }, signal)).cards[0]?.id
          : id;
      if (signal.aborted || !cardId) return;
      await request(
        "previewCard",
        {
          cardId,
          follow: true,
          search: {
            query,
            scope,
            mode,
            sort: column && direction ? { column, direction } : undefined,
          },
        },
        signal,
      );
      if (!signal.aborted) setError(undefined);
    }
    void follow().catch((reason: Error) => {
      if (!signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [enabled, id, query, scope, mode, column, direction]);
  return error;
}
