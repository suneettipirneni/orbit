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
  const points = daily
    .map((value, index) => {
      const x = history.length === 1 ? 50 : (100 * index) / (history.length - 1);
      return x.toFixed(2) + "," + (23 - (21 * value) / peak).toFixed(2);
    })
    .join(" ");
  return (
    <svg
      aria-hidden="true"
      className="activity-sparkline size-auto h-6 w-full"
      viewBox="0 0 100 25"
      preserveAspectRatio="none"
    >
      <polygon points={"0,25 " + points + " 100,25"} fill="currentColor" opacity=".09" />
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
