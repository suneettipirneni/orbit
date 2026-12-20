import type { ImportCounts as Counts } from "@orbit/contracts";
import { MetricGroup } from "@orbit/ui/components/metric-group";

interface ImportCountsProps {
  /** Totals grouped by category. */
  counts: Counts;
}

export function ImportCounts({ counts }: ImportCountsProps) {
  const metrics = [];
  for (const [label, value] of [
    ["Notes", counts.notes],
    ["Cards", counts.cards],
    ["Graded reviews", counts.reviews],
    ["Media files", counts.mediaFiles],
  ] as const) {
    if (value !== undefined) metrics.push([label, value.toLocaleString()] as const);
  }
  return (
    <MetricGroup
      className="flex flex-wrap gap-x-5 gap-y-1 border-y border-line py-2"
      metrics={metrics}
    />
  );
}
