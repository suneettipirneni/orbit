import { useEffect, useState } from "react";
import type { Commands, ReviewSummary } from "@orbit/contracts";
import { request } from "../../lib/api";

export function useReviewSummary() {
  const [summary, setSummary] = useState<ReviewSummary>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let generation = 0;
    function refresh() {
      const current = ++generation;
      void request("reviewSummary", {}).then(
        (next) => {
          if (current === generation) {
            setSummary(next);
            setError("");
          }
        },
        (reason: Error) => {
          if (current === generation) setError(reason.message);
        },
      );
    }
    refresh();
    window.addEventListener("orbit:refresh", refresh);
    return () => {
      generation++;
      window.removeEventListener("orbit:refresh", refresh);
    };
  }, []);
  async function act(action: Commands["reviewSummaryAction"]["input"]["action"], rating?: number) {
    if (!summary || pending) return;
    setPending(true);
    setError("");
    try {
      await request(
        "reviewSummaryAction",
        action === "browse" ? { id: summary.id, action, rating } : { id: summary.id, action },
      );
      if (action === "browse") setPending(false);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The study window could not complete that action.",
      );
      setPending(false);
    }
  }
  return { summary, pending, error, act };
}
