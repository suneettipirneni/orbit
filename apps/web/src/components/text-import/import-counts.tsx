import type { ImportCounts as Counts } from "@orbit/contracts";
import { MetricGroup } from "@orbit/ui/components/metric-group";

export function ImportCounts({ counts }: { counts: Counts }) {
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
