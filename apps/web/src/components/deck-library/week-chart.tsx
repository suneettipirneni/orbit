import { BarChart } from "../statistics/bar-chart";
import { ratings } from "../statistics/series";

type Day = { label: string; full: string; count: number; answers?: readonly number[] };

export function WeekChart({ days, history }: { days: Day[]; history: boolean }) {
  if (days.length && days.every((day) => day.count === 0)) {
    return (
      <figure aria-label={history ? "Answers by day" : "Scheduled reviews by day"}>
        <ol className="empty-week">
          {days.map((day, index) => (
            <li
              key={day.full}
              aria-current={index === (history ? days.length - 1 : 0) ? "date" : undefined}
            >
              <span>{day.label}</span>
              <span>{day.full}</span>
              <span className="sr-only">{history ? "0 answers" : "0 reviews due"}</span>
            </li>
          ))}
        </ol>
      </figure>
    );
  }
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
