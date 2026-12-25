import { useResizeObserver } from "@orbit/ui/hooks/use-resize-observer";
import { tickStep } from "d3-array";
import { useId, useRef, useState } from "react";
import { number, sum } from "./series";

export interface Bar {
  /** Human-readable text identifying this control. */
  label: string;
  /** Short label used on the chart axis. */
  axisLabel?: string;
  /** Values in display order. */
  values: readonly number[];
}

const ratings = ["var(--plot-again)", "var(--plot-hard)", "var(--plot-good)", "var(--plot-easy)"];
const height = 150;

// Keep the SVG size proportional to the number of series, even for 365 daily
// columns. Only the tooltip needs to know which column the user is inspecting.
function layout(bars: Bar[], count: number, width: number, fractional: boolean) {
  const peak = Math.max(0, ...bars.map((bar) => sum(bar.values)));
  const step = Math.max(fractional ? 0.1 : 1, tickStep(0, peak, 4));
  const divisions = Math.max(1, Math.ceil(peak / step));
  const scale = height / (divisions * step);
  const slot = width / Math.max(1, bars.length);
  const size = Math.min(32, slot * 0.74);
  const paths = Array<string>(count).fill("");
  const totals = Array<number>(count).fill(0);
  bars.forEach(({ values }, index) => {
    let y = height;
    const x = (index + 0.5) * slot - size / 2;
    values.forEach((value, i) => {
      if (!value) return;
      totals[i] += value;
      const h = value * scale;
      // Leave very thin marks intact in year and fractional-time views.
      const radius = count === 1 ? Math.min(5, size / 2, h) : size >= 6 ? Math.min(3, h / 3) : 0;
      paths[i] += radius
        ? `M${x} ${y}v${radius - h}q0 ${-radius} ${radius} ${-radius}h${size - 2 * radius}q${radius} 0 ${radius} ${radius}v${h - radius}Z`
        : `M${x} ${y}v${-h}h${size}v${h}Z`;
      y -= h;
    });
  });
  const longest = Math.max(1, ...bars.map((bar) => (bar.axisLabel ?? bar.label).length));
  // Reserve a full interval per label, including the two half intervals at the edges.
  const stride = Math.max(1, Math.ceil((longest * 8 + 12) / slot));
  const intervals = Math.max(0, Math.floor(bars.length / stride) - 1);
  const first = Math.floor((bars.length - 1 - intervals * stride) / 2);
  const labels = bars.flatMap((bar, i) =>
    i >= first && (i - first) % stride === 0 && i <= first + intervals * stride
      ? [{ x: ((i + 0.5) / bars.length) * 100, label: bar.axisLabel ?? bar.label }]
      : [],
  );
  const ticks = Array.from({ length: divisions + 1 }, (_, i) => ({
    y: 100 - (100 * i) / divisions,
    label: number(i * step),
  }));
  return { paths, totals, ticks, labels };
}

interface BarChartProps {
  /** Data points grouped by chart category. */
  bars: Bar[];
  /** Labels for the plotted series. */
  series: string[];
  /** Unit used for axis labels and values. */
  unit: string;
  /** Heading shown to the user. */
  title: string;
}

export function BarChart({ bars, series, unit, title }: BarChartProps) {
  const gradient = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  const [active, inspect] = useState<number>();
  useResizeObserver(plot, (_, { contentRect: rect }) => {
    if (rect.width) setWidth(rect.width);
  });

  const { paths, totals, ticks, labels } = layout(bars, series.length, width, unit === "minutes");
  const color = (i: number) => (series.length === 1 ? "var(--chart-1)" : ratings[i]);
  const selected = active === undefined ? undefined : bars[active];
  const center = selected ? (100 * (active! + 0.5)) / bars.length : 0;
  return (
    <figure aria-label={title}>
      <div
        data-slot="chart"
        className="h-44 w-full pt-2 pr-2 pb-7 text-caption text-muted-foreground tabular-nums"
        style={{ paddingLeft: Math.max(...ticks.map((t) => t.label.length)) * 0.72 + 1 + "em" }}
      >
        <div
          ref={plot}
          className="relative h-full outline-offset-4"
          role="application"
          aria-label={title + ". Use the left and right arrow keys to inspect values."}
          tabIndex={0}
          onFocus={() => inspect(0)}
          onBlur={() => inspect(undefined)}
          onPointerLeave={() => inspect(undefined)}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            inspect(
              Math.max(
                0,
                Math.min(
                  bars.length - 1,
                  Math.floor(((event.clientX - rect.left) / rect.width) * bars.length),
                ),
              ),
            );
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") return inspect(undefined);
            if (!bars.length) return;
            const index = active ?? 0;
            if (event.key === "ArrowRight") inspect(Math.min(index + 1, bars.length - 1));
            else if (event.key === "ArrowLeft") inspect(Math.max(0, index - 1));
            else if (event.key === "Home") inspect(0);
            else if (event.key === "End") inspect(bars.length - 1);
            else return;
            event.preventDefault();
          }}
        >
          <svg
            aria-hidden="true"
            className="absolute size-full"
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
          >
            {series.length === 1 && (
              <defs>
                <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="var(--chart-highlight)" />
                  <stop offset="1" stopColor="var(--orbit-blue-400)" />
                </linearGradient>
              </defs>
            )}
            {ticks.map(({ y }) => (
              <line
                key={y}
                y1={y + "%"}
                y2={y + "%"}
                x2="100%"
                stroke="var(--color-line)"
                strokeDasharray="3 4"
              />
            ))}
            {paths.map((d, i) => (
              <path
                key={series[i]}
                data-series={series[i]}
                d={d}
                fill={series.length === 1 ? `url(#${gradient})` : color(i)}
              />
            ))}
          </svg>
          {ticks.map(({ y, label }) => (
            <span
              aria-hidden
              key={y}
              className="absolute right-full mr-2 -translate-y-1/2"
              style={{ top: y + "%" }}
            >
              {label}
            </span>
          ))}
          {labels.map(({ x, label }) => (
            <span
              aria-hidden
              key={x}
              className="absolute top-full mt-2 -translate-x-1/2 whitespace-nowrap"
              style={{
                left: `clamp(${label.length * 0.36}em, ${x}%, 100% - ${label.length * 0.36}em)`,
              }}
            >
              {label}
            </span>
          ))}
          <div aria-live="polite" aria-atomic="true" className="pointer-events-none">
            {selected && (
              <>
                <div
                  className="absolute inset-y-0 -translate-x-1/2 bg-foreground/10"
                  style={{ left: center + "%", width: 100 / bars.length + "%" }}
                />
                <div
                  role="tooltip"
                  className="absolute top-1 z-10 w-max max-w-full rounded-md border bg-popover px-3 py-2 text-popover-foreground shadow-md"
                  style={{ left: center + "%", transform: `translateX(-${center}%)` }}
                >
                  <strong>{selected.label}</strong>
                  {series.map((name, i) => (
                    <div className="flex items-center gap-3" key={name}>
                      <span>
                        <i
                          className="mr-1 inline-block size-2 rounded-full"
                          style={{ background: color(i) }}
                        />
                        {name}
                      </span>
                      <b className="ml-auto">{number(selected.values[i])}</b>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <figcaption className="chart-legend">
        {series.map((label, i) => (
          <span key={label}>
            <i aria-hidden="true" style={{ backgroundColor: color(i) }} />
            {label} <b>{number(totals[i])}</b>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
