import { ProgressRing } from "@orbit/ui/components/progress-ring";
import { useState } from "react";
import type { StudyDay } from "@orbit/contracts";
import { HistoryMetrics } from "../src/components/statistics/history-metrics";
import type { ActivityMeasure } from "../src/components/statistics/activity-sparkline";

const history = [4, 7, 3, 10, 6, 8, 10].map((count, index): StudyDay => ({
  date: "2026-11-" + String(24 + index),
  startMs: Date.UTC(2026, 10, 24 + index),
  answers: [0, 1, count - 2, 1],
  milliseconds: [0, 6000, (count - 2) * (12000 + 2000 * index), 8000],
}));
export function MetricSpecimen() {
  const [metric, change] = useState<ActivityMeasure>("answers");
  return (
    <div className="statistics overflow-hidden rounded-sheet border border-line p-3">
      <HistoryMetrics
        data={{ history, added: 15, learn: 0, relearn: 0 }}
        measure={metric}
        change={change}
      />
      <div className="flex flex-wrap items-center gap-5 border-t border-line p-4">
        <ProgressRing value={42} total={48}>
          <strong className="text-metric">87.5%</strong>
        </ProgressRing>
        <div>
          <h3>True retention</h3>
          <p>42 passed of 48 eligible reviews</p>
        </div>
      </div>
    </div>
  );
}
