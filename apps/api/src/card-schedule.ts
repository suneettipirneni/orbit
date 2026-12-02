import type { ScheduleChange } from "@orbit/contracts";
export function validSchedule(v: ScheduleChange) {
  if (!v || typeof v !== "object") return false;
  switch (v.action) {
    case "due":
      return typeof v.days === "string" && !!v.days.trim();
    case "reset":
      return typeof v.restorePosition === "boolean" && typeof v.resetCounts === "boolean";
    case "reposition":
      return (
        Number.isInteger(v.start) &&
        v.start >= 0 &&
        v.start <= 1000000 &&
        Number.isInteger(v.step) &&
        v.step >= 1 &&
        v.step <= 10000 &&
        typeof v.random === "boolean" &&
        typeof v.shift === "boolean"
      );
    case "grade":
      return ["Again", "Hard", "Good", "Easy"].includes(v.rating);
    default:
      return false;
  }
}
