import type { ActivityMeasure } from "./activity-sparkline";
import { SelectField } from "@orbit/ui/components/select-field";
import { useState } from "react";
import { Card, CardHeader, CardTitle, CardAction, CardContent } from "@orbit/ui/components/ui/card";
import type { StudyDay } from "@orbit/contracts";
import { BarChart } from "./bar-chart";
import { dateLabel, duration, number, ratings, sum, totals } from "./series";
export function ReviewHistory({
  history,
  metric,
}: {
  history: StudyDay[];
  metric: ActivityMeasure;
}) {
  const [bucket, setBucket] = useState(history.length > 90 ? 30 : 1);
  const bars = Array.from({ length: Math.ceil(history.length / bucket) }, (_, i) => {
    const days = history.slice(i * bucket, (i + 1) * bucket);
    return {
      axisLabel: dateLabel(days[0].date),
      label:
        dateLabel(days[0].date) + (days.length > 1 ? " – " + dateLabel(days.at(-1)!.date) : ""),
      values: totals(days, metric).map((v) => (metric === "answers" ? v : v / 60000)),
    };
  });
  const peak = history.reduce<{ date: string; count: number } | undefined>((best, day) => {
    const count = sum(day[metric]);
    return count > (best?.count ?? 0) ? { date: day.date, count } : best;
  }, undefined);
  return (
    <Card
      size="sm"
      className="stat-history min-w-0 rounded-xl border border-border py-4 gap-3 ring-0 [&_[data-slot=chart]]:h-44"
    >
      <CardHeader>
        <CardTitle>
          <h2>Review history</h2>
        </CardTitle>
        <CardAction>
          <SelectField
            aria-label="Group review history"
            value={bucket}
            onValueChange={(selectionValue) => setBucket(Number(selectionValue))}
            items={[
              { label: "Daily", value: "1" },
              { label: "7-day groups", value: "7" },
              { label: "30-day groups", value: "30" },
            ]}
          />
        </CardAction>
      </CardHeader>
      <CardContent>
        {peak && (
          <p className="mb-2 flex flex-wrap items-baseline gap-x-1.5 text-control text-muted-foreground">
            <strong className="font-medium text-foreground">Busiest day</strong>
            {dateLabel(peak.date)} ·{" "}
            {metric === "answers"
              ? number(peak.count) + (peak.count === 1 ? " review" : " reviews")
              : duration(peak.count)}
          </p>
        )}
        <BarChart
          key={bucket + "-" + metric}
          bars={bars}
          series={ratings}
          unit={metric === "answers" ? "reviews" : "minutes"}
          title={metric === "answers" ? "Review count by date" : "Review time in minutes"}
        />
        {metric === "milliseconds" && <small>Time in minutes</small>}
      </CardContent>
    </Card>
  );
}
