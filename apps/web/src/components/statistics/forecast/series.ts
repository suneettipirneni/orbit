import { bin, extent, ticks } from "d3-array";
import type { Commands } from "@orbit/contracts";
export type Forecast = Commands["dueForecast"]["output"];
export function forecastSeries(data: Forecast, range: number, backlog: boolean) {
  const entries = Object.entries(data.days)
    .map(([day, count]) => [Number(day), count] as [number, number])
    .filter(([day]) => backlog || day >= 0);
  const [minimum, maximum] = extent(entries, ([day]) => day);
  const start = backlog ? (minimum ?? 0) : 0;
  const end = range || maximum || 0;
  const boundaries = ticks(start, end, Math.min(70, end - start));
  const bins =
    end < start
      ? []
      : bin<[number, number], number>()
          .value(([day]) => day)
          .domain([start, end])
          .thresholds(boundaries)(entries);
  // D3 uses half-open bins except for its inclusive final boundary. Preserve
  // those integer-day intervals for labels and exact browser drilldown queries.
  const bars = bins.map((bucket, index) => {
    const lower = bucket.x0!;
    const upper = index === bins.length - 1 ? end : bucket.x1! - 1;
    return {
      lower,
      upper,
      label: lower === upper ? `Day ${lower}` : `Days ${lower}–${upper}`,
      values: [bucket.reduce((sum, [, count]) => sum + count, 0)],
    };
  });
  const total = bars.reduce((sum, bar) => sum + bar.values[0], 0);
  return {
    bars,
    total,
    average: Math.round(total / Math.max(1, end - start)),
    tomorrow: data.days[1] ?? 0,
  };
}
