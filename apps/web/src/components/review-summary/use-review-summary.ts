import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { useEffect, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";

export interface WebSummary {
  id: string;
  act: (input: Commands["reviewSummaryAction"]["input"]) => Promise<void>;
  exit: () => void;
}

const load = (id: string | undefined, signal: AbortSignal) =>
  request("reviewSummary", { id }, signal);
export function useReviewSummary(web?: WebSummary) {
  const [revision, setRevision] = useState(0);
  const { source, data: summary } = useAsyncRead(load, web?.id, revision);
  const [error, setError] = useState("");
  const { pending, run } = useButtonAction();
  useEffect(() => {
    const refresh = () => setRevision((v) => v + 1);
    window.addEventListener("orbit:refresh", refresh);
    return () => window.removeEventListener("orbit:refresh", refresh);
  }, []);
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
