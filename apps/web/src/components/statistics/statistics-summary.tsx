import { useState } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { HistoryMetrics } from "./history-metrics";
import type { ActivityMeasure } from "./activity-sparkline";
import { RetentionPanel } from "./retention-panel";
import { ReviewHistory } from "./review-history";
interface StatisticsSummaryProps {
  /** Snapshot used to render the statistics summary. */
  data: StudyStatistics;
}

export function StatisticsSummary({ data }: StatisticsSummaryProps) {
  const [metric, setMetric] = useState<ActivityMeasure>("answers");
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 @min-[900px]:grid-cols-[minmax(0,1fr)_268px]">
      <div className="workspace-panel min-w-0 px-4 pt-4 @max-[480px]:px-2">
        <HistoryMetrics data={data} measure={metric} change={setMetric} />
        <ReviewHistory key={data.history.length} history={data.history} metric={metric} />
      </div>
      <RetentionPanel retention={data.retention} />
    </div>
  );
}
