export type ManualRating = "Again" | "Hard" | "Good" | "Easy";
export type ScheduleChange =
  | { action: "due"; days: string }
  | { action: "reset"; restorePosition: boolean; resetCounts: boolean }
  | { action: "reposition"; start: number; step: number; random: boolean; shift: boolean }
  | { action: "grade"; rating: ManualRating };
export interface ScheduleScope {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Candidate scheduling states for the current card. */
  states: [number, number, number, number];
  /** Records that meet the action's requirements. */
  eligible: number;
  /** Upper boundary of the allowed range. */
  top: number;
  /** Lower boundary of the allowed range. */
  bottom: number;
  /** Study days included in this view. */
  days: string;
  /** Return cards to their original queue positions. */
  restorePosition: boolean;
  /** Clear review and lapse counts when rescheduling. */
  resetCounts: boolean;
  /** Randomize the order of affected cards. */
  random: boolean;
  /** Offset to apply to the schedule. */
  shift: boolean;
}
export interface ScheduleCommands {
  /** Request schedule scope. */
  scheduleScope: { input: { cardIds: number[] }; output: ScheduleScope };
  /** Request schedule cards. */
  scheduleCards: {
    input: { ticket: string; change: ScheduleChange };
    output: { count: number; canUndo: boolean };
  };
  /** Undo schedule. */
  undoSchedule: { input: { ticket: string }; output: void };
}
