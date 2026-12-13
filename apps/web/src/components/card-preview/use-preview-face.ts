import { useCallback } from "react";
import { useAsyncRead } from "@orbit/react-hooks";
import { request } from "../../lib/api";

export function usePreviewFace(
  cardId: number,
  side: "question" | "answer",
  typedAnswer: string,
  revision = 0,
) {
  const load = useCallback(
    async (id: number, signal: AbortSignal) => {
      const [frame, card] = await Promise.all([
        request("templateFrame", {}, signal),
        request("previewFace", { cardId: id, side, typedAnswer }, signal),
      ]);
      return { id, frame, card };
    },
    [side, typedAnswer],
  );
  // Keep the sandbox alive across a flip. A different card gets its own
  // boundary so its predecessor cannot reveal answers or replay audio.
  const {
    data: result,
    source,
    error,
  } = useAsyncRead(load, cardId, revision, { keepPrevious: "sameKey" });
  return { result, source, error };
}
