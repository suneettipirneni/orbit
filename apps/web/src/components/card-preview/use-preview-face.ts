import { useEffect, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";
export function usePreviewFace(
  cardId: number,
  side: "question" | "answer",
  typedAnswer: string,
  revision = 0,
) {
  const [result, setResult] = useState<{
    id: number;
    frame: string;
    card: Commands["previewFace"]["output"];
  }>();
  const [error, setError] = useState<{ id: number; message: string }>();
  useEffect(() => {
    let current = true;
    void Promise.all([
      request("templateFrame", {}),
      request("previewFace", { cardId, side, typedAnswer }),
    ]).then(
      ([frame, card]) => {
        if (current) {
          setResult({ id: cardId, frame, card });
          setError(undefined);
        }
      },
      (e: Error) => {
        if (current) setError({ id: cardId, message: e.message });
      },
    );
    return () => {
      current = false;
    };
  }, [cardId, side, typedAnswer, revision]);
  return {
    result: result?.id === cardId ? result : undefined,
    error: error?.id === cardId ? error.message : undefined,
  };
}
