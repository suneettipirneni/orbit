import type { StudyStatistics } from "@orbit/contracts";
import { number, percent, sum } from "./series";
import { Card, CardHeader, CardTitle, CardContent } from "@orbit/ui/components/ui/card";

export function RetentionPanel({ retention }: { retention: StudyStatistics["retention"] }) {
  const { young, mature } = retention;
  const passed = young[0] + mature[0],
    eligible = sum(young) + sum(mature);
  const cohorts = [
    ["Young", "Under 21 days", young],
    ["Mature", "21 days or more", mature],
  ] as const;
  return (
    <Card
      size="sm"
      className="retention-panel min-w-0 gap-2 rounded-xl border border-border bg-card ring-0"
    >
      <CardHeader className="flex items-center justify-between gap-3">
        <CardTitle>
          <h2>True retention</h2>
        </CardTitle>
        <strong className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
          {percent(passed, eligible)}
        </strong>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col items-start gap-1">
          <p className="text-control tabular-nums">
            {eligible ? (
              <>
                <strong className="font-medium">{number(passed)} passed</strong>
                <span className="text-muted-foreground">
                  {" "}
                  of {number(eligible)} eligible reviews
                </span>
              </>
            ) : (
              "No eligible reviews"
            )}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3 border-t border-line pt-2">
          {cohorts.map(([label, interval, counts]) => {
            const total = sum(counts);
            return (
              <div className="flex flex-col gap-1 text-xs" key={label}>
                <dt title={interval} className="text-muted-foreground">
                  {label}
                </dt>
                <dd>
                  <strong className="font-medium tabular-nums">{percent(counts[0], total)}</strong>
                </dd>
              </div>
            );
          })}
        </dl>
      </CardContent>
    </Card>
  );
}
