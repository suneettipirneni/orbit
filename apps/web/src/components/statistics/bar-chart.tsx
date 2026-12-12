import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@orbit/ui/components/ui/chart";
import {
  Bar as Series,
  BarChart as RechartsBarChart,
  CartesianGrid,
  LabelList,
  XAxis,
  YAxis,
} from "recharts";
import { useId } from "react";
import { number } from "./series";

export interface Bar {
  label: string;
  axisLabel?: string;
  values: readonly number[];
}

export function BarChart({
  bars,
  series,
  unit,
  title,
  compact = false,
}: {
  bars: Bar[];
  series: string[];
  unit: string;
  title: string;
  compact?: boolean;
}) {
  const gradient = useId();
  const config: ChartConfig = {};
  const keys = series.map((label, i) => {
    const key = "series" + i;
    config[key] = {
      label,
      color:
        series.length === 1
          ? "var(--chart-1)"
          : ["var(--plot-again)", "var(--plot-hard)", "var(--plot-good)", "var(--plot-easy)"][i],
    };
    return key;
  });
  const axisLabels = new Map(bars.map((bar) => [bar.label, bar.axisLabel]));
  const data = bars.map((bar) => ({
    label: bar.label,
    total: bar.values.reduce((total, value) => total + value, 0),
    ...Object.fromEntries(keys.map((key, i) => [key, bar.values[i]])),
  }));
  return (
    <figure aria-label={title}>
      <ChartContainer config={config} className={compact ? "h-32 w-full" : "h-44 w-full"}>
        <RechartsBarChart
          accessibilityLayer
          data={data}
          title={title}
          maxBarSize={compact ? 28 : 32}
          margin={{ top: compact ? 24 : 8, right: 8, bottom: 0, left: 0 }}
        >
          {series.length === 1 && (
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="var(--chart-highlight)" />
                <stop offset="1" stopColor="var(--orbit-blue-400)" />
              </linearGradient>
            </defs>
          )}
          <CartesianGrid vertical={false} strokeDasharray="3 4" />
          <XAxis
            dataKey="label"
            tick={{ fill: "var(--orbit-neutral-500)" }}
            tickLine={false}
            axisLine={false}
            minTickGap={compact ? 0 : 12}
            interval={compact ? 0 : undefined}
            tickFormatter={(label) => axisLabels.get(label) ?? label}
          />
          <YAxis
            hide={compact}
            width="auto"
            tick={{ fill: "var(--orbit-neutral-500)" }}
            tickLine={false}
            axisLine={false}
            allowDecimals={unit === "minutes"}
            tickFormatter={number}
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          {keys.map((key, index) => (
            <Series
              key={key}
              dataKey={key}
              stackId="reviews"
              radius={series.length === 1 ? [5, 5, 0, 0] : 0}
              fill={series.length === 1 ? `url(#${gradient})` : `var(--color-${key})`}
              isAnimationActive={false}
            >
              {compact && index === keys.length - 1 && (
                <LabelList
                  dataKey="total"
                  position="top"
                  offset={6}
                  className="fill-muted-foreground text-caption tabular-nums"
                  formatter={(value) => number(Number(value))}
                />
              )}
            </Series>
          ))}
        </RechartsBarChart>
      </ChartContainer>
      {(!compact || series.length > 1) && (
        <figcaption className="chart-legend">
          {series.map((label, i) => (
            <span key={label}>
              <i aria-hidden="true" style={{ backgroundColor: config[keys[i]].color }} />
              {label} <b>{number(bars.reduce((total, bar) => total + bar.values[i], 0))}</b>
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
