import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { useEffect, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";

const load = (_: null, signal: AbortSignal) => request("reviewSummary", {}, signal);
export function useReviewSummary() {
  const [revision, setRevision] = useState(0);
  const { source, data: summary } = useAsyncRead(load, null, revision);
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
        await request(
          "reviewSummaryAction",
          action === "browse" ? { id: summary.id, action, rating } : { id: summary.id, action },
          signal,
        );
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
