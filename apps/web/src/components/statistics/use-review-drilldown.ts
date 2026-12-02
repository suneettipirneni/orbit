import { useEffect, useEffectEvent, useState } from "react";
import { request } from "../../lib/api";
import type { BrowseReviews } from "./review-count";

export function useReviewDrilldown(deckId: number | undefined, browse: (query: string) => void) {
  const [period, setPeriod] = useState<{ startMs: number; endMs: number; rating?: number }>();
  const [error, setError] = useState("");
  const navigate = useEffectEvent(browse);
  useEffect(() => {
    if (!period) return;
    let current = true;
    request("statisticsCards", { ...period, deckId }).then(
      (query) => {
        if (current) navigate(query);
      },
      (e: Error) => {
        if (current) setError(e.message);
      },
    );
    return () => {
      current = false;
    };
  }, [period, deckId]);
  const browseReviews: BrowseReviews = (startMs, lastDayStartMs, rating) => {
    setError("");
    setPeriod({ startMs, endMs: lastDayStartMs + 86400000, rating });
  };
  return { browseReviews, error };
}
