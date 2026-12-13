import { useLatestAction } from "@orbit/react-hooks";
import { useState } from "react";
import { request } from "../../lib/api";
import type { BrowseReviews } from "./review-count";

export function useReviewDrilldown(deckId: number | undefined, browse: (query: string) => void) {
  const [error, setError] = useState("");
  const { change } = useLatestAction<{ startMs: number; endMs: number; rating?: number }>(
    async (period, signal) => {
      try {
        const query = await request("statisticsCards", { ...period, deckId }, signal);
        if (!signal.aborted) browse(query);
      } catch (e) {
        if (!signal.aborted) setError((e as Error).message);
      }
    },
  );
  const browseReviews: BrowseReviews = (startMs, lastDayStartMs, rating) => {
    setError("");
    change({ startMs, endMs: lastDayStartMs + 86400000, rating });
  };
  return { browseReviews, error };
}
