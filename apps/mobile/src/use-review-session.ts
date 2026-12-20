import { useId, useOptimistic, useState } from "react";
import { useIsFocused } from "expo-router";
import { impactAsync, ImpactFeedbackStyle } from "expo-haptics";
import { useReducedMotion } from "react-native-reanimated";
import { useButtonAction, type ReadResult } from "@orbit/react-hooks";
import { submitGrade } from "@orbit/contracts/study-review";
import { useMutation } from "@orbit/sync-client/react";
import { reviewer, message, nextTurn, type Grade, type Turn } from "./collection";
import { usePreference } from "./preferences";
import { reviewSteps } from "./review-steps";
import { maxFlightMs } from "./review-swipe";
import { reviewWrite } from "./review-write";
import { useHomeReview } from "./use-home-review";
import { useReviewChanges, type ReviewProgress } from "./use-review-changes";
import { useWatchReview } from "./use-watch-review";

const gradeImpact = {
  again: ImpactFeedbackStyle.Heavy,
  hard: ImpactFeedbackStyle.Rigid,
  good: ImpactFeedbackStyle.Light,
  easy: ImpactFeedbackStyle.Soft,
} satisfies Record<Grade, ImpactFeedbackStyle>;

type Rating = { id: string; grade: Grade };

export function useReviewSession(deck: string, ready: ReadResult<Turn | null>) {
  const [turn, setTurn] = useState(ready.data ?? null);
  const activity = useId();
  const session = ready.data?.id ?? activity;
  const answer = useMutation(
    ({ id, grade }: Rating) =>
      submitGrade(
        id,
        (ticket) => reviewer.grade(ticket, grade, session),
        (ticket) => reviewer.gradeResult(ticket, grade, session),
      ),
    {
      id: turn?.id,
      ...reviewWrite,
    },
  );
  const [revealed, reveal] = useState(false);
  const [answers, setAnswers] = useState(0);
  const [retained, setRetained] = useState(0);
  const [receipts, setReceipts] = useState<number[]>([]);
  const bury = useMutation((id: string) => reviewer.buryReview(id), reviewWrite);
  const undoRating = useMutation((step: number) => reviewer.undoReview(step), reviewWrite);
  const [error, fail] = useState(ready.error ?? "");
  const { pending: busy, run } = useButtonAction();
  // A queued React transition can outlive the grade animation. Keep its
  // feedback attached to the exact presentation that was answered.
  const [rating, select] = useOptimistic<Rating | null>(null);
  const selected = rating && rating.id === turn?.id ? rating.grade : undefined;
  const haptics = usePreference("haptics");
  const reduceMotion = useReducedMotion();
  const focused = useIsFocused();

  const present = (next: Turn | null) => {
    reveal(false);
    setTurn(next);
    fail("");
  };
  const retain = (steps: number[], progress?: ReviewProgress) => {
    if (progress) {
      setAnswers(progress.answers);
      setRetained(progress.retainedAnswers);
    }
    setReceipts((local) => reviewSteps(local, steps, "refresh"));
  };
  const change = useReviewChanges(
    deck,
    session,
    turn,
    focused && !busy,
    present,
    setTurn,
    retain,
    fail,
  );
  const latest = receipts[0];
  const recordGrade = (steps: number[]) => {
    setAnswers((n) => n + 1);
    setReceipts((local) => reviewSteps(local, steps, "grade"));
  };
  useHomeReview({
    activity,
    session,
    deck,
    answers,
    turn,
    revealed,
    focused,
    busy,
    error,
    changed: !!change,
    reveal,
    recordGrade,
    present,
    fail,
  });
  // Every action holds the same lock until the next card is ready.
  function advance(commit?: (signal: AbortSignal) => Promise<void>) {
    return run(async (signal) => {
      try {
        if (commit) await commit(signal);
        if (!signal.aborted) await nextTurn(deck).then(present);
      } catch (error) {
        fail(message(error));
      }
    });
  }
  function retry() {
    return advance();
  }
  function deferCard() {
    if (!turn || change) return;
    advance(async (signal) => {
      await bury.run(turn.id);
      // A burial now tops Anki's undo stack. Do not undo an older rating.
      if (!signal.aborted) setReceipts([]);
    });
  }
  function undo() {
    if (!latest || change) return;
    advance(async (signal) => {
      await undoRating.run(latest);
      if (signal.aborted) return;
      setAnswers((n) => n - 1);
      setReceipts((local) => local.filter((step) => step !== latest));
    });
  }
  function showAnswer() {
    if (!focused || busy || change || revealed) return;
    reveal(true);
    if (haptics) void impactAsync(ImpactFeedbackStyle.Light).catch(() => {});
  }
  function rate(grade: Grade) {
    if (!turn || change) return;
    advance(async (signal) => {
      // Acknowledge the accepted rating without delaying or failing the grade.
      if (haptics) void impactAsync(gradeImpact[grade]).catch(() => {});
      if (!reduceMotion) select({ id: turn.id, grade });
      // Save immediately, but let rating feedback finish before nextTurn
      // issues another card and starts its timer.
      const [steps] = await Promise.all([
        answer.run({ id: turn.id, grade }),
        reduceMotion ? undefined : new Promise<void>((resolve) => setTimeout(resolve, maxFlightMs)),
      ]);
      if (signal.aborted) return;
      recordGrade(steps);
    });
  }
  const remote = useWatchReview(
    focused && !error ? (turn?.id ?? null) : null,
    revealed,
    busy || !!change,
    showAnswer,
    rate,
  );
  return {
    turn,
    answers,
    retained,
    revealed,
    selected,
    focused,
    busy,
    error,
    change,
    remote,
    undo,
    canUndo: !!latest && !busy && !change,
    deferCard,
    showAnswer,
    rate,
    retry,
  };
}
