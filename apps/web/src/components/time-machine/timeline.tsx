import { Fragment, useState, useRef, type PointerEvent } from "react";
import type { Commands, TimeRange } from "@orbit/contracts";
import { StepBack, StepForward, Maximize2, RotateCcw } from "lucide-react";
import { Input } from "@orbit/ui/components/ui/input";
import { Button } from "@orbit/ui/button";

type Activity = Commands["timeMachine"]["output"]["activity"];
const stamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
export const when = (time: number) => stamp.format(time);
const dateLabel = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
export const clock = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
export function dateRange(range: TimeRange) {
  return dateLabel.format(range.from) === dateLabel.format(range.to)
    ? dateLabel.format(range.from)
    : shortDate.format(range.from) + " – " + shortDate.format(range.to);
}
const bars = 96;
function axis(scope: TimeRange) {
  const span = scope.to - scope.from;
  const unit =
    [
      1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400,
      172800, 259200, 432000,
    ].find((seconds) => seconds * 1000 >= span / 8) ?? 604800;
  const date = new Date(scope.from);
  date.setHours(0, 0, 0, 0);
  const format = new Intl.DateTimeFormat(
    undefined,
    unit >= 86400
      ? { month: "short", day: "numeric" }
      : {
          ...(span >= 86400000 ? { day: "numeric", month: "short" } : {}),
          hour: "numeric",
          minute: unit < 3600 || unit % 3600 ? "2-digit" : undefined,
          second: unit < 60 ? "2-digit" : undefined,
        },
  );
  const ticks = [];
  if (span < 3000) return [{ left: 0, label: clock.format(scope.from) }];
  const step = unit * 1000;
  for (
    let time = +date + Math.ceil((scope.from - Number(date)) / step) * step;
    time <= scope.to;
    time += step
  ) {
    const left = ((time - scope.from) * 100) / span;
    if (left > 96) break;
    ticks.push({ left, label: format.format(time) });
  }
  return ticks;
}
interface TimelineProps {
  /** Calendar date represented by this entry. */
  date: React.ReactNode;
  /** Time ranges available for comparison. */
  periods: React.ReactNode;
  /** Restricts which records the operation can affect. */
  scope: TimeRange;
  /** Boundaries of the selection. */
  range: TimeRange;
  /** Activity snapshot for the current session. */
  activity: Activity;
  /** Reports the edited value to the owner. */
  change: (range: TimeRange) => void;
  /** Changes the time scale of the timeline. */
  zoom: () => void;
  /** Restores the initial values. */
  reset: () => void;
}

export function Timeline({
  date,
  periods,
  scope,
  range,
  activity,
  change,
  zoom,
  reset,
}: TimelineProps) {
  const span = Math.max(1, scope.to - scope.from);
  const ratio = (value: number) => (value - scope.from) / span;
  const start = ratio(range.from),
    end = ratio(range.to);
  type Handle = "from" | "to";
  const [hover, point] = useState<number | Handle>();
  const drag = useRef<number | { side: Handle; x: number; time: number }>(undefined);
  const visible = activity.filter((a) => a.time >= scope.from && a.time <= scope.to);
  const { from, to } = scope;
  const ticks = axis({ from, to });
  const bins = Array<number>(bars).fill(0);
  let last: number | undefined,
    previous: number | undefined,
    next: number | undefined,
    events = 0;
  for (const { time, count } of visible) {
    const bin = Math.min(bars - 1, Math.floor(ratio(time) * bars));
    bins[bin] += count;
    if (time >= range.from && time <= range.to) {
      previous = last;
      last = time;
    }
    if (time > range.to) next ??= time;
    if (time >= range.from && time <= range.to) events += count;
  }
  const max = Math.max(1, ...bins);
  const tick = new Intl.DateTimeFormat(
    undefined,
    span > 2 * 86400000
      ? { month: "short", day: "numeric" }
      : span < 240000
        ? { hour: "numeric", minute: "2-digit", second: "2-digit" }
        : { hour: "numeric", minute: "2-digit" },
  );
  function locate(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return Math.min(bars - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * bars)));
  }
  const at = (bin: number) => scope.from + Math.ceil((span * bin) / bars);
  const windowFor = (a: number, b: number) => ({
    from: at(Math.min(a, b)),
    to: Math.max(
      at(Math.min(a, b)),
      Math.min(scope.to, at(Math.max(a, b) + 1) - (Math.max(a, b) === bars - 1 ? 0 : 1)),
    ),
  });
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    const active = drag.current;
    if (typeof active === "object") {
      // Measure motion from the actual grab point. Native range dragging centers
      // the thumb on the pointer, shifting an outward-facing grip on first move.
      const delta = (e.clientX - active.x) / e.currentTarget.getBoundingClientRect().width;
      const value = active.time + Math.round(span * delta);
      const side = active.side;
      change({
        ...range,
        [side]:
          side === "from"
            ? Math.max(from, Math.min(range.to, value))
            : Math.min(to, Math.max(range.from, value)),
      });
      return;
    }
    const bin = locate(e);
    if (active !== undefined) change(windowFor(active, bin));
    point(
      active === undefined && e.target instanceof HTMLInputElement
        ? (e.target.dataset.handle as Handle)
        : bin,
    );
  }
  return (
    <div className="tm-scope">
      <div className="tm-top">
        {date}
        {periods}
      </div>
      <div
        className="tm-track"
        aria-label="Drag to select a time range"
        role="group"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          if (e.target instanceof HTMLInputElement) {
            e.preventDefault();
            e.target.focus({ preventScroll: true });
            const side = e.target.dataset.handle as Handle;
            drag.current = { side, x: e.clientX, time: range[side] };
            point(side);
          } else {
            drag.current = locate(e);
            point(drag.current);
          }
        }}
        onPointerMove={move}
        onPointerUp={(e) => {
          if (drag.current === undefined || !e.isPrimary) return;
          move(e);
          drag.current = undefined;
          point(undefined);
        }}
        onLostPointerCapture={() => {
          drag.current = undefined;
        }}
        onPointerLeave={() => point(undefined)}
      >
        {ticks.map(({ left, label }) => (
          <i className="tm-tick" aria-hidden="true" key={left} style={{ left: left + "%" }}>
            <span
              style={{
                transform: `translateX(clamp(max(-100%, -${left}cqw), -50%, ${100 - left}cqw - 100%))`,
              }}
            >
              {label}
            </span>
          </i>
        ))}
        <div
          className="tm-window"
          data-selected={start > 0 || end < 1}
          style={{ left: start * 100 + "%", right: (1 - end) * 100 + "%" }}
        />
        <div
          className="tm-bars"
          style={{ gridTemplateColumns: `repeat(${bars}, 1fr)` }}
          aria-hidden="true"
        >
          {bins.map((count, i) => (
            <i
              key={i}
              style={{
                height: count ? Math.max(4, (92 * count) / max) + "%" : "0px",
                opacity:
                  hover === i
                    ? 1
                    : !count
                      ? 0.18
                      : at(i) <= range.to && (i === bars - 1 || at(i + 1) > range.from)
                        ? 1
                        : 0.24,
              }}
            />
          ))}
        </div>
        {typeof hover === "number" && (
          <i className="tm-guide" style={{ left: ((hover + 0.5) * 100) / bars + "%" }} />
        )}
        {typeof hover === "number" && (
          <span
            className="tm-tooltip"
            style={{ left: `clamp(72px,${((hover + 0.5) * 100) / bars}%,100% - 72px)` }}
          >
            {tick.format(at(hover))} · {bins[hover].toLocaleString()}{" "}
            {bins[hover] === 1 ? "event" : "events"}
          </span>
        )}
        {typeof hover === "string" && (
          <span
            className="tm-tooltip"
            style={{ left: `clamp(78px,${ratio(range[hover]) * 100}%, 100% - 78px)` }}
          >
            {scope.to - scope.from >= 86400000 ? when(range[hover]) : clock.format(range[hover])}
          </span>
        )}
        {(["from", "to"] as const).map((k) => (
          <Fragment key={k}>
            <Input
              className="!border-none !bg-transparent !p-0 !shadow-none !ring-0"
              data-handle={k}
              aria-label={k === "from" ? "Start of comparison" : "End of comparison"}
              aria-valuetext={when(range[k])}
              type="range"
              min={scope.from}
              max={scope.to}
              value={range[k]}
              step={1}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(event.key))
                  return;
                event.preventDefault();
                const value =
                  range[k] +
                  (["ArrowLeft", "ArrowDown"].includes(event.key) ? -1 : 1) *
                    (event.shiftKey ? 60000 : 1000);
                change({
                  ...range,
                  [k]: Math.max(
                    k === "from" ? scope.from : range.from,
                    Math.min(k === "from" ? range.to : scope.to, value),
                  ),
                });
              }}
              onChange={(e) =>
                change({
                  ...range,
                  [k]:
                    k === "from"
                      ? Math.min(range.to, e.target.valueAsNumber)
                      : Math.max(range.from, e.target.valueAsNumber),
                })
              }
            />
            <span
              className="tm-grip"
              aria-hidden="true"
              data-handle={k}
              style={{ left: ratio(range[k]) * 100 + "%" }}
            />
          </Fragment>
        ))}
      </div>
      <div className="tm-bottom">
        <div className="tm-period">
          <strong>
            {events.toLocaleString()} {events === 1 ? "event" : "events"}
          </strong>
          <span>
            {clock.format(range.from)} – {clock.format(range.to)}
          </span>
        </div>{" "}
        <div className="tm-play">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous batch"
            title="Previous batch"
            disabled={previous === undefined}
            onClick={() => change({ ...range, to: previous! })}
          >
            <StepBack />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next batch"
            title="Next batch"
            disabled={next === undefined}
            onClick={() => change({ ...range, to: next! })}
          >
            <StepForward />
          </Button>
          <span className="mx-1 h-4 border-l" />
          <Button
            className="ml-auto"
            size="icon-sm"
            title="Zoom in"
            aria-label="Zoom in"
            variant="ghost"
            disabled={end - start >= 1 || range.to - range.from < 1000}
            onClick={zoom}
          >
            <Maximize2 />
          </Button>
          <Button size="icon-sm" title="Reset" aria-label="Reset" variant="ghost" onClick={reset}>
            <RotateCcw />
          </Button>
        </div>
      </div>
    </div>
  );
}
