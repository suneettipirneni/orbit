import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { useRefreshRevision } from "../../lib/use-refresh-revision";
import { useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";

export interface WebSummary {
  /** Identifier for this web summary. */
  id: string;
  /** Runs an action from the review summary. */
  act: (input: Commands["reviewSummaryAction"]["input"]) => Promise<void>;
  /** Leaves the current view. */
  exit: () => void;
}

const load = (id: string | undefined, signal: AbortSignal) =>
  request("reviewSummary", { id }, signal);
export function useReviewSummary(web?: WebSummary) {
  const revision = useRefreshRevision();
  const { source, data: summary } = useAsyncRead(load, web?.id, revision);
  const [error, setError] = useState("");
  const { pending, run } = useButtonAction();
  function act(action: Commands["reviewSummaryAction"]["input"]["action"], rating?: number) {
    if (!summary) return;
    return run(async (signal) => {
      setError("");
      try {
        const input =
          action === "browse"
            ? ({ id: summary.id, action, rating } as const)
            : { id: summary.id, action };
        if (web) await web.act(input);
        else await request("reviewSummaryAction", input, signal);
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "The study window could not complete that action.",
        );
      }
    });
  }
  return { source, pending, error, act };
}
