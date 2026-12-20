import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@orbit/ui/components/ui/chart";
import type { ReviewHour } from "@orbit/contracts";
import { hourLabel, number } from "../series";

const series = {
  total: { label: "Reviews", color: "var(--chart-1)" },
  rate: { label: "Correct", color: "var(--chart-2)" },
};
interface HourChartProps {
  /** Hours included in this report. */
  hours: ReviewHour[];
}

export function HourChart({ hours }: HourChartProps) {
  const rows = hours.map(({ correct, total }, hour) => ({
    hour: hourLabel(hour),
    total,
    rate: total ? (100 * correct) / total : null,
  }));
  return (
    <figure aria-label="Review volume and accuracy by hour">
      <ChartContainer config={series} className="h-40 w-full">
        <ComposedChart
          data={rows}
          accessibilityLayer
          margin={{ top: 8, bottom: 0, left: 0, right: 0 }}
        >
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="hour"
            ticks={["00:00", "06:00", "12:00", "18:00"]}
            interval={0}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            yAxisId="reviews"
            width="auto"
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            yAxisId="rate"
            orientation="right"
            width="auto"
            domain={[0, 100]}
            ticks={[0, 50, 100]}
            tickFormatter={(v) => v + "%"}
            axisLine={false}
            tickLine={false}
          />
          <ChartTooltip
            content={
              <ChartTooltipContent
                formatter={(v, key) => (
                  <>
                    <span className="text-muted-foreground">
                      {key === "rate" ? "Correct" : "Reviews"}
                    </span>
                    <span className="ml-auto tabular-nums">
                      {number(Number(v))}
                      {key === "rate" && "%"}
                    </span>
                  </>
                )}
              />
            }
          />
          <Bar
            yAxisId="reviews"
            dataKey="total"
            fill="var(--color-total)"
            radius={[2, 2, 0, 0]}
            maxBarSize={30}
            isAnimationActive={false}
          />
          <Line
            yAxisId="rate"
            dataKey="rate"
            stroke="var(--color-rate)"
            strokeWidth={2}
            dot={{ r: 2, fill: "var(--color-rate)" }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ChartContainer>
      <figcaption className="chart-legend">
        <span>
          <i aria-hidden="true" className="bg-chart-1" />
          Reviews
        </span>
        <span>
          <i aria-hidden="true" className="bg-chart-2" />
          Correct (%)
        </span>
      </figcaption>
    </figure>
  );
}
