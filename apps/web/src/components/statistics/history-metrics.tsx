import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import type { StudyStatistics } from "@orbit/contracts";
import { ActivitySparkline, type ActivityMeasure } from "./activity-sparkline";
import { duration, number, sum, totals } from "./series";

const measures = [
  { value: "answers", label: "Reviews", format: number },
  { value: "milliseconds", label: "Review time", format: duration },
] as const;

export function HistoryMetrics({
  data,
  measure,
  change,
}: {
  data: Pick<StudyStatistics, "history" | "added" | "learn" | "relearn">;
  measure: ActivityMeasure;
  change: (measure: ActivityMeasure) => void;
}) {
  return (
    <>
      <ToggleGroup
        aria-label="Review history metric"
        className="stat-metrics grid w-full grid-cols-2 items-stretch gap-0 rounded-none"
        value={[measure]}
        onValueChange={([next]) => {
          if (next === "answers" || next === "milliseconds") change(next);
        }}
      >
        {measures.map(({ value, label, format }) => {
          const total = format(sum(totals(data.history, value)));
          return (
            <ToggleGroupItem
              key={value}
              value={value}
              aria-label={label + ", " + total}
              className="h-auto min-w-0 justify-between gap-3 rounded-none border-b-2 border-transparent px-5 py-5 text-left first:border-r first:border-r-border aria-pressed:border-b-primary aria-pressed:bg-selected/35 focus-visible:ring-inset"
            >
              <span className="grid min-w-0 gap-1.5">
                <span className="text-control font-medium text-muted-foreground">{label}</span>
                <span className="metric-total text-metric tabular-nums">{total}</span>
              </span>
              <span className="metric-trend" aria-hidden="true">
                <ActivitySparkline history={data.history} measure={value} />
              </span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      <dl className="stat-breakdown">
        {(
          [
            ["Cards added", data.added],
            ["Learning answers", data.learn],
            ["Relearning answers", data.relearn],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{number(value)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
