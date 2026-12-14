import { useSyncStatus } from "@orbit/react-hooks";
import { useEffect, useRef } from "react";
import { db, message, type Turn } from "./collection";

// Refresh only after an applied change. An acknowledgement, status tick or
// media chunk must never flip an answer back or restart the review timer.
export function useReviewChanges(
  deck: string,
  current: Turn | null,
  active: boolean,
  present: (turn: Turn | null) => void,
  update: (turn: Turn | null) => void,
  retain: (steps: number[]) => void,
  fail: (message: string) => void,
) {
  const revision = useSyncStatus((state) => state.revision ?? 0);
  const seen = useRef(0);
  const token = current?.id ?? null;
  useEffect(() => {
    if (!active || seen.current === revision) return;
    let cancelled = false;
    // The actor revalidates the displayed card against the rebuilt queue.
    // Defer while grading so a slow refresh cannot override a local answer.
    void db
      .refreshReview(deck, token)
      .then((raw) => {
        if (cancelled) return;
        const { turn, steps }: { turn?: Turn; steps: number[] } = JSON.parse(raw);
        const next = turn ?? null;
        retain(steps);
        seen.current = revision;
        if (next && next.id === token) update(next);
        else present(next);
      })
      .catch((error) => {
        if (!cancelled) {
          seen.current = revision;
          fail(message(error));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [active, deck, revision, token, present, update, retain, fail]);
}
