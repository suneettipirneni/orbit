import { Card } from "@orbit/ui/components/ui/card";
import type { BrowseReviews } from "./review-count";
import { Button } from "@orbit/ui/button";
import { Calendar, CalendarDayButton } from "@orbit/ui/components/ui/calendar";
import type { ComponentProps } from "react";
import { useState } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { dateLabel, duration, sum } from "./series";
function dateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

interface ReviewDayProps extends ComponentProps<typeof CalendarDayButton> {}

export function ReviewDay({ children, modifiers, ...props }: ReviewDayProps) {
  return (
    <CalendarDayButton
      {...props}
      modifiers={modifiers}
      title={props["aria-label"]}
      data-activity={
        modifiers.heavy
          ? "high"
          : modifiers.moderate
            ? "mid"
            : modifiers.reviewed
              ? "low"
              : undefined
      }
    >
      {children}
    </CalendarDayButton>
  );
}

interface ReviewCalendarProps {
  /** Review activity grouped by study day. */
  history: StudyStatistics["history"];
  /** Opens matching cards in the browser. */
  browse: BrowseReviews;
}

export function ReviewCalendar({ history, browse }: ReviewCalendarProps) {
  const months = [...new Set(history.map((d) => d.date.slice(0, 7)))];
  const [index, setIndex] = useState(months.length - 1);
  const month = months[Math.min(index, months.length - 1)];
  const days = history.filter((day) => day.date.startsWith(month));
  const [selected, setSelected] = useState("");
  const active = days.find((day) => day.date === selected) ?? days.at(-1)!;
  const start = new Date(month + "-01T12:00:00");
  const byDate = new Map(history.map((day) => [day.date, day]));
  const count = (date: Date) => sum(byDate.get(dateKey(date))?.answers ?? []);
  return (
    <Card className="stat-panel review-calendar">
      <header>
        <h2>Review calendar</h2>
        <div className="activity-legend" aria-label="Reviews per day: 1–9, 10–39, 40 or more">
          <span>Less</span>
          <i data-activity="low" title="1–9 reviews" />
          <i data-activity="mid" title="10–39 reviews" />
          <i data-activity="high" title="40 or more reviews" />
          <span>More</span>
        </div>
      </header>
      <Calendar
        className="mx-auto bg-transparent"
        aria-label="Day to inspect"
        mode="single"
        required
        month={start}
        weekStartsOn={1}
        showOutsideDays={false}
        startMonth={new Date(months[0] + "-01T12:00:00")}
        endMonth={new Date(months.at(-1) + "-01T12:00:00")}
        onMonthChange={(date) => setIndex(Math.max(0, months.indexOf(dateKey(date).slice(0, 7))))}
        selected={new Date(active.date + "T12:00:00")}
        onSelect={(date) => setSelected(dateKey(date))}
        disabled={(date) => !byDate.has(dateKey(date))}
        labels={{
          labelPrevious: () => "Previous month",
          labelNext: () => "Next month",
          labelDayButton: (date) => dateLabel(dateKey(date)) + ", " + count(date) + " reviews",
        }}
        modifiers={{
          reviewed: (date) => count(date) > 0,
          moderate: (date) => count(date) >= 10,
          heavy: (date) => count(date) >= 40,
        }}
        components={{ DayButton: ReviewDay }}
      />
      <div className="chart-legend calendar-detail" aria-live="polite">
        <strong>{dateLabel(active.date)}</strong>
        <span>{sum(active.answers)} reviews</span>
        <span>{duration(sum(active.milliseconds))}</span>
        {sum(active.answers) > 0 && (
          <Button
            variant="ghost"
            className="review-count ml-auto"
            aria-label={"Browse selected day, " + active.date}
            onClick={() => browse(active.startMs, active.startMs)}
          >
            View cards
          </Button>
        )}
      </div>
    </Card>
  );
}
