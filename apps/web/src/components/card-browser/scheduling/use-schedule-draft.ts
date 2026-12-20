import { useReducer } from "react";
import type { ScheduleScope, ScheduleChange, ManualRating } from "@orbit/contracts";
export const modes = {
  due: "Set due date",
  reposition: "Reposition new cards",
  reset: "Reset to new",
  grade: "Grade now",
} as const;
export type Action = keyof typeof modes;
interface Draft {
  /** Primary action offered to the user. */
  action: Action;
  /** Study days included in this view. */
  days: string;
  /** Beginning of the selected range. */
  start: string;
  /** Position within the current sequence. */
  step: string;
  /** Randomize the order of affected cards. */
  random: boolean;
  /** Offset to apply to the schedule. */
  shift: boolean;
  /** Return cards to their original queue positions. */
  restorePosition: boolean;
  /** Clear review and lapse counts when rescheduling. */
  resetCounts: boolean;
  /** Grade assigned to the answer. */
  rating: ManualRating | "";
}
function command(d: Draft, scope: ScheduleScope): ScheduleChange | undefined {
  switch (d.action) {
    case "due":
      return d.days.trim() ? { action: "due", days: d.days.trim() } : undefined;
    case "reset":
      return { action: "reset", resetCounts: d.resetCounts, restorePosition: d.restorePosition };
    case "grade":
      return d.rating ? { action: "grade", rating: d.rating } : undefined;
    case "reposition": {
      const start = Number(d.start),
        step = Number(d.step);
      if (
        !scope.eligible ||
        !d.start.trim() ||
        !Number.isInteger(start) ||
        start < 0 ||
        start > 1000000 ||
        !Number.isInteger(step) ||
        step < 1 ||
        step > 10000
      )
        return;
      return { action: "reposition", start, step, random: d.random, shift: d.shift };
    }
  }
}
export function useScheduleDraft(scope: ScheduleScope, initialAction: Action = "due") {
  const [d, patch] = useReducer(
    (state: Draft, update: Partial<Draft>) => ({ ...state, ...update }),
    scope,
    (s) => ({
      action: initialAction,
      days: s.days,
      start: "0",
      step: "1",
      random: s.random,
      shift: s.shift,
      restorePosition: s.restorePosition,
      resetCounts: s.resetCounts,
      rating: "" as const,
    }),
  );
  return { d, patch, change: command(d, scope), label: modes[d.action] };
}
