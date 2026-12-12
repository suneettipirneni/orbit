import type { StudyDay } from "@orbit/contracts";
import { Input } from "@orbit/ui/components/ui/input";
import { useMemo, useState } from "react";
import { dateLabel, duration, number, sum } from "../statistics/series";

/** The scheduler supplies local study dates, ending with today's study day. */
export function StudyDays({ history }: { history: StudyDay[] }) {
  const [index, setIndex] = useState(6);
  const [preview, setPreview] = useState<number>();
  const [dismissed, setDismissed] = useState(false);
  const days = useMemo(
    () =>
      history.slice(-7).map((day) => {
        const count = sum(day.answers);
        const date = dateLabel(day.date, { weekday: "short", month: "short", day: "numeric" });
        const reviews = number(count) + (count === 1 ? " review" : " reviews");
        const label = [date, reviews, ...(count ? [duration(sum(day.milliseconds))] : [])].join(
          " · ",
        );
        return {
          date: day.date,
          weekday: dateLabel(day.date, { weekday: "narrow" }),
          label,
          active: count > 0,
        };
      }),
    [history],
  );
  if (days.length !== 7) return null;
  const current = preview ?? index;
  return (
    <div className="study-days" data-dismissed={dismissed || undefined}>
      <Input
        className="h-7 border-0 p-0"
        type="range"
        min={0}
        max={6}
        value={index}
        aria-label="Study activity over the last seven days"
        aria-valuetext={days[index]!.label}
        onPointerDown={() => {
          setPreview(undefined);
          setDismissed(false);
        }}
        onFocus={() => setDismissed(false)}
        onKeyDown={(event) => {
          setPreview(undefined);
          setDismissed(event.key === "Escape");
        }}
        onChange={(event) => {
          setPreview(undefined);
          setDismissed(false);
          setIndex(event.currentTarget.valueAsNumber);
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse" || event.buttons) return;
          const { left, width } = event.currentTarget.getBoundingClientRect();
          setPreview(Math.max(0, Math.min(6, Math.floor(((event.clientX - left) / width) * 7))));
          setDismissed(false);
        }}
        onPointerLeave={() => setPreview(undefined)}
      />
      <ol aria-hidden="true">
        {days.map((day, position) => (
          <li
            key={day.date}
            data-active={day.active || undefined}
            data-preview={position === current || undefined}
          >
            <time dateTime={day.date} aria-current={position === 6 ? "date" : undefined}>
              {day.weekday}
            </time>
          </li>
        ))}
      </ol>
      <span className="day-readout" aria-hidden="true">
        <span key={current}>{days[current]!.label}</span>
      </span>
    </div>
  );
}
