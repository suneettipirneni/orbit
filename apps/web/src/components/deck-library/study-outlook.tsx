import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { PhaseBar } from "@orbit/ui/components/phase-bar";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { Button } from "@orbit/ui/button";
import { WeekChart } from "./week-chart";
import { useState } from "react";
import type { DeckRow, StudyStatistics } from "@orbit/contracts";
import { dateLabel, sum, duration } from "../statistics/series";
import { DeckMark } from "./deck-mark";

interface StudyOutlookProps {
  /** Decks included in this study outlook. */
  decks: DeckRow[];
  /** Snapshot used to render the study outlook. */
  data?: StudyStatistics;
  /** Failure to report for the current operation. */
  error?: string;
  /** Reports the chosen item to the owner. */
  select: (id: number) => void;
}

export function StudyOutlook({ decks, data, error, select }: StudyOutlookProps) {
  const [period, setPeriod] = useState<"forecast" | "history" | "availability">("forecast");
  const leaders =
    period !== "availability"
      ? []
      : decks
          .map((deck) => ({ deck, due: deck.new + deck.learning + deck.review }))
          .filter(({ due }) => due > 0)
          .sort((a, b) => b.due - a.due);
  const reviews = data ? sum(data.history.flatMap((day) => day.answers)) : 0;
  const last = data?.history.at(-1)?.date;
  const days =
    period === "history"
      ? data?.history.map((day) => ({
          label: dateLabel(day.date, { weekday: "short" }),
          full: dateLabel(day.date),
          count: sum(day.answers),
          answers: day.answers,
        }))
      : data?.forecast.slice(0, 7).map((count, index) => {
          const date = new Date(last + "T12:00:00");
          date.setDate(date.getDate() + index);
          return {
            count,
            label: index === 0 ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" }),
            full: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
          };
        });
  const total = days && sum(days.map((day) => day.count));
  return (
    <section className="study-outlook" aria-label="Study overview">
      <div className="outlook-series">
        <header>
          <div>
            <h2>
              {period === "availability"
                ? "Available by deck"
                : period === "forecast"
                  ? "Upcoming reviews"
                  : "Review activity"}
            </h2>
            {period === "availability" ? (
              <p>
                {sum(decks.map((d) => d.new + d.learning + d.review)).toLocaleString()} available
                today
              </p>
            ) : total === 0 ? (
              <p>
                {period === "forecast"
                  ? "No reviews due in the next 7 days"
                  : "No reviews in the last 7 days"}
              </p>
            ) : (
              <p>
                {total?.toLocaleString() ?? "—"}{" "}
                {period === "forecast"
                  ? "due in the next 7 days"
                  : reviews === 1
                    ? "answer in the last 7 days"
                    : "answers in the last 7 days"}
              </p>
            )}
          </div>
          <ViewSwitch
            className="outlook-switch"
            label="Chart series"
            value={period}
            options={[
              { value: "forecast", label: "Forecast" },
              { value: "history", label: "Activity" },
              { value: "availability", label: "By deck" },
            ]}
            changeAction={(next) => setPeriod(next)}
          />
        </header>
        {data && reviews > 0 ? (
          <p className="weekly-total">
            Last 7 days · {reviews.toLocaleString()} {reviews === 1 ? "review" : "reviews"} ·{" "}
            {duration(sum(data.history.flatMap((day) => day.milliseconds)))}
          </p>
        ) : null}
        {period !== "availability" &&
          (error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : (
            days && <WeekChart key={period} days={days} history={period === "history"} />
          ))}
        {period === "availability" && (
          <div className="outlook-load">
            {leaders.length ? (
              <ul>
                {leaders.map(({ deck, due }) => (
                  <li
                    key={deck.id}
                    className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-3"
                  >
                    <Button
                      variant="ghost"
                      className="min-w-0 max-w-full justify-self-start"
                      onClick={() => select(deck.id)}
                    >
                      <DeckMark name={deck.name} />
                      <span className="truncate">{deck.name}</span>
                      <span className="sr-only">
                        Inspect deck, {deck.new} new, {deck.learning} learning, {deck.review} review
                      </span>
                    </Button>
                    <PhaseBar counts={deck} total={leaders[0].due} />
                    <strong>{due}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No cards available today.</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
