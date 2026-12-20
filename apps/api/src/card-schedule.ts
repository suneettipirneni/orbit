import { isRecord, oneOf, safeInteger } from "./validation.ts";
import type { ScheduleChange } from "@orbit/contracts";
export function validSchedule(v: unknown): v is ScheduleChange {
  if (!isRecord(v)) return false;
  switch (v.action) {
    case "due":
      return typeof v.days === "string" && !!v.days.trim();
    case "reset":
      return typeof v.restorePosition === "boolean" && typeof v.resetCounts === "boolean";
    case "reposition":
      return (
        safeInteger(v.start) &&
        v.start >= 0 &&
        v.start <= 1000000 &&
        safeInteger(v.step) &&
        v.step >= 1 &&
        v.step <= 10000 &&
        typeof v.random === "boolean" &&
        typeof v.shift === "boolean"
      );
    case "grade":
      return oneOf(["Again", "Hard", "Good", "Easy"], v.rating);
    default:
      return false;
  }
}
