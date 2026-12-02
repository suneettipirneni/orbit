import { useState } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { HistoryMetrics } from "./history-metrics";
import type { ActivityMeasure } from "./activity-sparkline";
import { RetentionPanel } from "./retention-panel";
import { ReviewHistory } from "./review-history";
export function StatisticsSummary({ data }: { data: StudyStatistics }) {
  const [metric, setMetric] = useState<ActivityMeasure>("answers");
  return (
    <div className="mb-4 grid min-w-0 gap-4">
      <div className="grid min-w-0 items-stretch gap-4 @min-[900px]:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
          <HistoryMetrics data={data} measure={metric} change={setMetric} />
        </div>
        <RetentionPanel retention={data.retention} />
      </div>
      <ReviewHistory key={data.history.length} history={data.history} metric={metric} />
    </div>
  );
}
