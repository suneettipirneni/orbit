import { CircleCheck, Clock3 } from "lucide-react";
import { useSelectionTrack } from "@orbit/ui/hooks/use-selection-track";
import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import type { StudyStatistics } from "@orbit/contracts";
import { ActivitySparkline, type ActivityMeasure } from "./activity-sparkline";
import { duration, number, sum, totals } from "./series";

const measures = [
  { value: "answers", label: "Reviews", icon: CircleCheck, format: number },
  { value: "milliseconds", label: "Review time", icon: Clock3, format: duration },
] as const;

interface HistoryMetricsProps {
  /** Snapshot used to render the history metrics. */
  data: Pick<StudyStatistics, "history" | "added" | "learn" | "relearn">;
  /** Quantity plotted by the activity view. */
  measure: ActivityMeasure;
  /** Reports the edited value to the owner. */
  change: (measure: ActivityMeasure) => void;
}

export function HistoryMetrics({ data, measure, change }: HistoryMetricsProps) {
  const track = useSelectionTrack<HTMLDivElement>(measure);
  const activeDays = data.history.filter((day) => sum(day.answers) > 0).length;
  return (
    <>
      <ToggleGroup
        ref={track}
        aria-label="Review history metric"
        className="selection-track stat-metrics grid w-full grid-cols-2 items-stretch gap-3 rounded-none"
        value={[measure]}
        onValueChange={([next]) => {
          if (next === "answers" || next === "milliseconds") change(next);
        }}
      >
        {measures.map(({ value, label, icon: Icon, format }) => {
          const total = format(sum(totals(data.history, value)));
          return (
            <ToggleGroupItem
              key={value}
              value={value}
              data-measure={value}
              className="h-auto min-w-0 items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 text-left aria-pressed:border-action/50 aria-pressed:bg-transparent focus-visible:ring-inset"
            >
              <span className="grid min-w-0 gap-1">
                <span className="flex items-center gap-1.5 text-control font-medium text-muted-foreground">
                  <Icon aria-hidden="true" className="size-4 @max-[400px]:hidden" />
                  {label}
                </span>
                <span className="metric-total text-display font-semibold text-ink tabular-nums @max-[540px]:text-metric">
                  {total}
                </span>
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
            ["Active days", activeDays],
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
