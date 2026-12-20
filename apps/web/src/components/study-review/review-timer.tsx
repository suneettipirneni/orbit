import { Clock3 } from "lucide-react";
import { useReviewTimer } from "./use-review-timer";

interface ReviewTimerProps {
  /** Time already spent on this turn in milliseconds. */
  elapsedMs: number;
  /** Whether automatic activity is paused. */
  paused: boolean;
  /** Maximum displayed duration in seconds. */
  limitSeconds: number;
}

export function ReviewTimer({ elapsedMs, paused, limitSeconds }: ReviewTimerProps) {
  const seconds = useReviewTimer(elapsedMs, paused, limitSeconds);
  const label = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <span
      role="timer"
      aria-label="Review timer"
      aria-live="off"
      title={paused ? "Timer stopped on answer" : "Time on this card"}
      className="mr-2 inline-flex items-center gap-1.5 text-control text-muted-foreground tabular-nums"
    >
      <Clock3 className="size-3.5" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
