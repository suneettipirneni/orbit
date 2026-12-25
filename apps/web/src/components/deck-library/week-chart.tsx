import { number, ratings, sum } from "../statistics/series";
import { Tooltip, TooltipContent, TooltipTrigger } from "@orbit/ui/components/ui/tooltip";

const colors = ["var(--plot-again)", "var(--plot-hard)", "var(--plot-good)", "var(--plot-easy)"];

type Day = { label: string; full: string; count: number; answers?: readonly number[] };

interface WeekChartProps {
  /** Study days included in this view. */
  days: Day[];
  /** Whether to include historical changes. */
  history: boolean;
}

export function WeekChart({ days, history }: WeekChartProps) {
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
  // The library always has seven equal-width columns. CSS can lay them
  // out without loading the Statistics chart runtime or measuring axes.
  const peak = Math.max(1, ...days.map((day) => day.count));
  return (
    <figure aria-label={history ? "Answers by day" : "Scheduled reviews by day"}>
      <ol className="week-bars">
        {days.map((day, index) => {
          const detail = [
            day.full,
            number(day.count) + (history ? " answers" : " scheduled reviews"),
            ...(day.answers?.map((value, i) => ratings[i] + " " + number(value)) ?? []),
          ].join(" · ");
          return (
            <li
              key={day.full}
              aria-current={index === (history ? days.length - 1 : 0) ? "date" : undefined}
            >
              <Tooltip>
                <TooltipTrigger
                  render={<div />}
                  role="img"
                  aria-label={detail}
                  tabIndex={index === 0 ? 0 : -1}
                  onKeyDown={(event) => {
                    const step =
                      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                    if (!step) return;
                    event.preventDefault();
                    const item = event.currentTarget.parentElement;
                    const next = step > 0 ? item?.nextElementSibling : item?.previousElementSibling;
                    next?.querySelector<HTMLElement>('[role="img"]')?.focus();
                  }}
                >
                  <span
                    aria-hidden
                    className="week-bar"
                    style={{ height: (day.count / peak) * 100 + "%" }}
                  >
                    <span className="week-total">{number(day.count)}</span>
                    {day.answers?.map((value, i) => (
                      <i key={ratings[i]} style={{ flexGrow: value, backgroundColor: colors[i] }} />
                    ))}
                  </span>
                  <span aria-hidden className="week-label">
                    {day.label}
                  </span>
                </TooltipTrigger>
                <TooltipContent>{detail}</TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ol>
      {history && (
        <figcaption className="chart-legend">
          {ratings.map((label, i) => (
            <span key={label}>
              <i aria-hidden style={{ backgroundColor: colors[i] }} />
              {label} <b>{number(sum(days.map((day) => day.answers?.[i] ?? 0)))}</b>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
