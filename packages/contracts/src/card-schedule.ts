export type ManualRating = "Again" | "Hard" | "Good" | "Easy";
export type ScheduleChange =
  | { action: "due"; days: string }
  | { action: "reset"; restorePosition: boolean; resetCounts: boolean }
  | { action: "reposition"; start: number; step: number; random: boolean; shift: boolean }
  | { action: "grade"; rating: ManualRating };
export interface ScheduleScope {
  ticket: string;
  states: [number, number, number, number];
  eligible: number;
  top: number;
  bottom: number;
  days: string;
  restorePosition: boolean;
  resetCounts: boolean;
  random: boolean;
  shift: boolean;
}
export interface ScheduleCommands {
  scheduleScope: { input: { cardIds: number[] }; output: ScheduleScope };
  scheduleCards: {
    input: { ticket: string; change: ScheduleChange };
    output: { count: number; canUndo: boolean };
  };
  undoSchedule: { input: { ticket: string }; output: void };
}
