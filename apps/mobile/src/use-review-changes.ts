import { reviewChange, reviewChangeFor, type ReviewChange } from "@orbit/contracts/study-review";
import { useSyncStatus } from "@orbit/sync-client/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { reviewer, message, type Turn } from "./collection";

import type { ReviewProgress } from "@orbit/study-sync/reviewer";
export type { ReviewProgress } from "@orbit/study-sync/reviewer";

// Refresh only after an applied change. An acknowledgement, status tick or
// media chunk must never flip an answer back or restart the review timer.
export function useReviewChanges(
  deck: string,
  session: string,
  current: Turn | null,
  active: boolean,
  present: (turn: Turn | null) => void,
  update: (turn: Turn | null) => void,
  retain: (steps: number[], progress?: ReviewProgress) => void,
  fail: (message: string) => void,
) {
  const revision = useSyncStatus((state) => state.activeRevision ?? 0);
  // Keeping the accepted grade can close a comparison without writing a
  // single card. Only a session showing a retained answer needs that wake.
  const conflicts = useSyncStatus((state) => state.conflicts);
  const seen = useRef({ revision: 0, conflicts: 0, retained: false });
  const token = current?.id ?? null;
  const card = current?.cardID;
  const [held, hold] = useState<{ token: string; reason: ReviewChange }>();
  const handlers = useEffectEvent(() => ({ present, update, retain, fail }));
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const resolved = seen.current.retained && seen.current.conflicts !== conflicts;
    if (!active || (seen.current.revision === revision && !resolved)) return;

    // The actor revalidates the displayed card against the rebuilt queue.
    // Defer while grading so a slow refresh cannot override a local answer.
    void reviewer
      .refreshReview(deck, token, session)
      .then(({ turn, steps, queuedCardID, progress }) => {
        if (signal.aborted) return;
        const next = turn ?? null;
        const { present, update, retain, fail } = handlers();
        retain(steps, progress);
        seen.current = { revision, conflicts, retained: (progress?.retainedAnswers ?? 0) > 0 };
        if (token && card && !next) {
          // The native owner retired this ticket. Keep the current face,
          // including a revealed answer, until the student continues.
          hold({
            token,
            reason: reviewChangeFor(card, queuedCardID),
          });
          fail("");
        } else if (next && next.id === token) update(next);
        else present(next);
      })
      .catch((error) => {
        if (!signal.aborted) {
          seen.current = { ...seen.current, revision, conflicts };
          handlers().fail(message(error));
        }
      });
    return () => controller.abort();
  }, [active, deck, session, revision, conflicts, token, card]);
  return held && held.token === token ? reviewChange[held.reason] : undefined;
}
