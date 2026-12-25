import type { StudyDay } from "@orbit/contracts";
import { sum } from "./series";

export type ActivityMeasure = "answers" | "milliseconds";

interface ActivitySparklineProps {
  /** Review activity grouped by study day. */
  history: StudyDay[];
  /** Quantity plotted by the activity view. */
  measure: ActivityMeasure;
}

export function ActivitySparkline({ history, measure }: ActivitySparklineProps) {
  if (!history.length) return null;
  const daily = history.map((day) => sum(day[measure]));
  const peak = Math.max(0, ...daily);
  if (peak === 0) return null;
  // Keep each day legible in a small tile. A long range shares a single SVG path.
  const slot = 100 / daily.length;
  const bars = daily
    .map((value, index) => {
      if (!value) return "";
      const x = (index + 0.5) * slot;
      return "M" + x + " 23v-" + (21 * value) / peak;
    })
    .join(" ");
  return (
    <svg
      aria-hidden="true"
      className="activity-sparkline size-auto h-6 w-full"
      viewBox="0 0 100 25"
      preserveAspectRatio="none"
    >
      <path
        d={bars}
        fill="none"
        stroke="currentColor"
        strokeWidth={Math.min(4, slot * 0.6)}
        strokeLinecap="round"
        strokeDasharray={measure === "answers" && daily.length <= 30 ? "0.1 5" : undefined}
      />
    </svg>
  );
}
