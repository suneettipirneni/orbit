import { useSelectionTrack } from "@orbit/ui/hooks/use-selection-track";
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
  const track = useSelectionTrack<HTMLDivElement>(measure);
  const activeDays = data.history.filter((day) => sum(day.answers) > 0).length;
  return (
    <>
      <ToggleGroup
        ref={track}
        aria-label="Review history metric"
        className="selection-track stat-metrics grid w-full grid-cols-2 items-stretch gap-2 rounded-none"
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
              className="h-auto min-w-0 items-center justify-between gap-3 rounded-xl border border-transparent px-4 py-3 text-left aria-pressed:bg-transparent focus-visible:ring-inset"
            >
              <span className="grid min-w-0 gap-1">
                <span className="text-control font-medium text-muted-foreground">{label}</span>
                <span className="metric-total text-display tabular-nums @max-[540px]:text-metric">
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
