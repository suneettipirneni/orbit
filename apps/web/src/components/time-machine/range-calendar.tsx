import { useState } from "react";
import type { TimeRange } from "@orbit/contracts";
import { Calendar } from "@orbit/ui/components/ui/calendar";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { Button } from "@orbit/ui/button";

const short = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
function clock(time: number) {
  const date = new Date(time);
  return [date.getHours(), date.getMinutes(), date.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
interface RangeCalendarProps {
  /** Time at which the snapshot was evaluated. */
  now: number;
  /** Activity snapshot for the current session. */
  activity: { time: number; count: number }[];
  /** Starting value before any local edits. */
  initial: TimeRange;
  /** Cancels the pending operation. */
  cancel: () => void;
  /** Commits the current choices. */
  apply: (range: TimeRange) => void;
}

export function RangeCalendar({ now, activity, initial, cancel, apply }: RangeCalendarProps) {
  const earliest = now - 30 * 86400000;
  const [range, select] = useState(initial);
  const [anchor, start] = useState<Date>();
  const days = new Set(activity.map((a) => new Date(a.time).toDateString()));
  const count = activity.reduce(
    (total, a) => (a.time >= range.from && a.time <= range.to ? total + a.count : total),
    0,
  );
  const valid =
    range.from <= range.to &&
    range.from >= Math.floor(earliest / 1000) * 1000 &&
    range.to <= now + 999;
  function choose(date: Date) {
    const first = Math.min(+(anchor ?? date), +date),
      last = Math.max(+(anchor ?? date), +date);
    const end = new Date(last);
    end.setHours(23, 59, 59, 999);
    select({ from: Math.max(first, earliest), to: Math.min(+end, now) });
    start(anchor ? undefined : date);
  }
  return (
    <>
      <Calendar
        mode="range"
        className="tm-calendar"
        showOutsideDays={false}
        defaultMonth={new Date(initial.to)}
        startMonth={new Date(earliest)}
        endMonth={new Date(now)}
        selected={{ from: new Date(range.from), to: new Date(range.to) }}
        disabled={[{ before: new Date(earliest) }, { after: new Date(now) }]}
        modifiers={{ recorded: (d) => days.has(d.toDateString()) }}
        modifiersClassNames={{ recorded: "tm-day-active" }}
        onSelect={(_, date, modifiers) => {
          if (!modifiers.disabled) choose(date);
        }}
      />
      <p className="text-center text-caption text-muted-foreground" aria-live="polite">
        {anchor ? "Choose an end date or compare this day." : "Choose one day or a range of dates."}
      </p>
      <div className="grid grid-cols-2 gap-3 border-t pt-3">
        {(["from", "to"] as const).map((k) => (
          <FieldLabel key={k} className="grid w-full min-w-0 grid-cols-1 gap-1 text-caption">
            {k === "from" ? "From" : "To"} · {short.format(range[k])}
            <Input
              type="time"
              step={1}
              className="w-full min-w-0 rounded-lg px-1.5 text-xs"
              value={clock(range[k])}
              onChange={(event) => {
                if (!event.target.value) return;
                const [hours, minutes, seconds = 0] = event.target.value.split(":").map(Number);
                const next = new Date(range[k]);
                next.setHours(hours, minutes, seconds, k === "to" ? 999 : 0);
                select({ ...range, [k]: +next });
              }}
            />
          </FieldLabel>
        ))}
      </div>
      {!valid && (
        <p role="alert" className="text-destructive text-caption">
          Choose an ordered range within the last 30 days.
        </p>
      )}
      <div className="flex items-center justify-end gap-2 pt-1">
        <span
          className="mr-auto text-caption text-muted-foreground inline-flex items-center gap-1.5"
          role="status"
        >
          <span className="size-1.5 rounded-full bg-action" />
          {count.toLocaleString()} {count === 1 ? "event" : "events"}
        </span>
        <Button variant="ghost" onClick={cancel}>
          Cancel
        </Button>
        <Button
          disabled={!valid}
          onClick={() =>
            apply({ from: Math.max(earliest, range.from), to: Math.min(now, range.to) })
          }
        >
          Compare
        </Button>
      </div>
    </>
  );
}
