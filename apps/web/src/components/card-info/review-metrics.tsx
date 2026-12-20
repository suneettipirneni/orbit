import { MetricGroup } from "@orbit/ui/components/metric-group";
import type { ReviewEvent } from "@orbit/contracts";
import { percent, seconds } from "./format";

interface ReviewMetricsProps {
  /** Recorded events in display order. */
  log: ReviewEvent[];
}

export function ReviewMetrics({ log }: ReviewMetricsProps) {
  const reviews = log.filter((r) => r.rating >= 1 && r.rating <= 4);
  if (!reviews.length) return null;
  const again = reviews.filter((r) => r.rating === 1).length;
  const timing = reviews.reduce(
    (s, r) => ({
      sum: s.sum + r.seconds,
      min: Math.min(s.min, r.seconds),
      max: Math.max(s.max, r.seconds),
    }),
    { sum: 0, min: Infinity, max: 0 },
  );
  return (
    <MetricGroup
      className="activity-metrics"
      metrics={[
        ["Rated reviews", reviews.length],
        [
          "Rated Again",
          <>
            {again} <small>({percent(again / reviews.length)})</small>
          </>,
        ],
        ["Average answer time", seconds(timing.sum / reviews.length)],
        ["Fastest – slowest", seconds(timing.min) + " – " + seconds(timing.max)],
      ]}
    />
  );
}
