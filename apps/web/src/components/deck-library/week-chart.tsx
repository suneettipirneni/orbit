import { BarChart } from "../statistics/bar-chart";
import { ratings } from "../statistics/series";

type Day = { label: string; full: string; count: number; answers?: readonly number[] };

export function WeekChart({ days, history }: { days: Day[]; history: boolean }) {
  return (
    <BarChart
      compact
      title={history ? "Answers by day" : "Scheduled reviews by day"}
      series={history ? ratings : ["Scheduled reviews"]}
      unit={history ? "answers" : "reviews"}
      bars={days.map((day) => ({
        label: day.full,
        axisLabel: day.label,
        values: day.answers ?? [day.count],
      }))}
    />
  );
}
