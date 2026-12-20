import type { ActivityMeasure } from "./activity-sparkline";
import { SelectField } from "@orbit/ui/components/select-field";
import { useState } from "react";
import {
  CardHeader,
  CardTitle,
  CardAction,
  CardContent,
  CardDescription,
} from "@orbit/ui/components/ui/card";
import type { StudyDay } from "@orbit/contracts";
import { BarChart } from "./bar-chart";
import { dateLabel, duration, number, ratings, sum, totals } from "./series";
interface ReviewHistoryProps {
  /** Review activity grouped by study day. */
  history: StudyDay[];
  /** Quantity to display in this view. */
  metric: ActivityMeasure;
}

export function ReviewHistory({ history, metric }: ReviewHistoryProps) {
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
    <section className="stat-history grid min-w-0 grid-cols-1 gap-4 border-t border-line py-5 [&_[data-slot=chart]]:h-48">
      <CardHeader className="min-w-0">
        <CardTitle>
          <h2 className="text-title">Review history</h2>
        </CardTitle>
        <CardDescription className="@max-[380px]:col-span-full @max-[380px]:row-start-2">
          {peak
            ? `${dateLabel(peak.date)} · ${metric === "answers" ? number(peak.count) + " reviews" : duration(peak.count)} on your busiest day`
            : "No reviews in this period"}
        </CardDescription>
        <CardAction className="@max-[380px]:row-span-1 @max-[380px]:row-start-1">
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
      <CardContent className="min-w-0">
        <BarChart
          key={bucket + "-" + metric}
          bars={bars}
          series={ratings}
          unit={metric === "answers" ? "reviews" : "minutes"}
          title={metric === "answers" ? "Review count by date" : "Review time in minutes"}
        />
        {metric === "milliseconds" && <small>Time in minutes</small>}
      </CardContent>
    </section>
  );
}
