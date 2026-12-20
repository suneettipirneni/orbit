import { useState } from "react";
import type { SimulationResult } from "@orbit/contracts";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "@orbit/ui/components/ui/chart";
import { Tabs, TabsList, TabsTrigger } from "@orbit/ui/components/ui/tabs";
const series = {
  reviews: { label: "Reviews", color: "var(--chart-1)" },
  newCards: { label: "New cards", color: "var(--chart-2)" },
  minutes: { label: "Study minutes", color: "var(--chart-1)" },
  knowledge: { label: "Retained cards", color: "var(--chart-2)" },
};
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });
interface ForecastProps {
  /** Result returned for the current forecast. */
  result: SimulationResult;
}

export function Forecast({ result }: ForecastProps) {
  const [view, setView] = useState("cards");
  const data = result.dailyReviewCount.map((reviews, index) => ({
    day: index + 1,
    reviews,
    newCards: result.dailyNewCount[index],
    minutes: Number((result.dailyTimeCost[index] / 60).toFixed(1)),
    knowledge: Number(result.accumulatedKnowledgeAcquisition[index].toFixed(1)),
  }));
  const metrics = [
    ["Reviews / day", sum(result.dailyReviewCount) / data.length],
    ["Minutes / day", sum(result.dailyTimeCost) / data.length / 60],
    ["Retained at end", result.accumulatedKnowledgeAcquisition.at(-1) ?? 0],
  ] as const;
  return (
    <section aria-label="Simulation forecast" className="flex min-w-0 flex-col gap-5">
      <dl className="grid grid-cols-3 gap-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-1">
            <dt className="text-caption text-muted-foreground">{label}</dt>
            <dd className="text-metric tabular-nums">{format(value)}</dd>
          </div>
        ))}
      </dl>
      <Tabs value={view} onValueChange={setView}>
        <TabsList>
          <TabsTrigger value="cards">Cards</TabsTrigger>
          <TabsTrigger value="time">Time</TabsTrigger>
          <TabsTrigger value="knowledge">Retention</TabsTrigger>
        </TabsList>
      </Tabs>
      <ChartContainer config={series} className="h-64 w-full">
        <LineChart
          data={data}
          accessibilityLayer
          margin={{ left: 0, right: 12, top: 8, bottom: 0 }}
        >
          <CartesianGrid vertical={false} />
          <ChartLegend content={<ChartLegendContent />} />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            minTickGap={40}
            tickFormatter={(day) => `Day ${day}`}
          />
          <YAxis tickLine={false} axisLine={false} width={45} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(day) => `Day ${day}`} />} />
          {(view === "cards"
            ? ["reviews", "newCards"]
            : view === "time"
              ? ["minutes"]
              : ["knowledge"]
          ).map((key) => (
            <Line
              key={key}
              dataKey={key}
              stroke={`var(--color-${key})`}
              strokeWidth={2}
              dot={data.length === 1}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ChartContainer>
      <p className="text-caption text-muted-foreground">
        {data.length} days · {format(sum(result.dailyNewCount))} new cards introduced. Retained
        cards estimate how many answers you would recall; this is not a guaranteed schedule.
      </p>
    </section>
  );
}
