import { useEffect } from "react";

import { useStudyEvent } from "./use-study-event";

import { db, type Turn } from "./collection";

type HomeReview = {
  activity: string;
  session: string;
  deck: string;
  answers: number;
  turn: Turn | null;
  revealed: boolean;
  focused: boolean;
  busy: boolean;
  error: string;
  changed: boolean;
  reveal: (visible: boolean) => void;
  recordGrade: (steps: number[]) => void;
  present: (turn: Turn | null) => void;
  fail: (error: string) => void;
};

export function useHomeReview({
  activity,
  session,
  deck,
  answers,
  turn,
  revealed,
  focused,
  busy,
  error,
  changed,
  reveal,
  recordGrade,
  present,
  fail,
}: HomeReview) {
  const remaining = turn?.remaining ?? 0;
  useEffect(() => {
    if (!busy || error) db.reviewActivity(activity, answers, focused && !error ? remaining : 0);
  }, [activity, answers, busy, error, focused, remaining]);
  useEffect(
    () => () => {
      db.reviewActivity(activity, 0, 0);
      db.homeReview(activity, null);
    },
    [activity],
  );

  // A Home Screen action has already committed on the collection actor.
  // Adopt the issued turn directly so returning to Orbit preserves its timer.
  useStudyEvent("onHomeReview", (event) => {
    if (event.activity !== activity) return;
    const { action, steps, page } = event;
    if (action === "reveal") return reveal(true);
    if (action === "error") return fail("This review changed. Reload the current card.");
    recordGrade(steps);
    if (!page) return fail("Rating saved. Reload to continue studying.");
    const next: Turn | undefined = JSON.parse(page).turn;
    if (next) next.face.media = db.studyMedia;
    present(next ?? null);
  });
  useEffect(() => {
    if (!focused || !turn || error || changed || busy) {
      db.homeReview(activity, null);
      return;
    }
    const { front, back, css } = turn.face;
    db.homeReview(
      activity,
      JSON.stringify({
        session,
        deck,
        reviewed: answers,
        revealed,
        turn: {
          id: turn.id,
          remaining: turn.remaining,
          intervals: turn.intervals,
          face:
            front.length + back.length + css.length <= 2_000_000 ? { front, back, css } : undefined,
        },
      }),
    );
  }, [activity, session, deck, answers, turn, revealed, focused, error, changed, busy]);
}
