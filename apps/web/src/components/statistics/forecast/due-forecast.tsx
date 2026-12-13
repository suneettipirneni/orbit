import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import { Card } from "@orbit/ui/components/ui/card";
import { ChartColumn, Table2 } from "lucide-react";
import { useReducer } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { SelectField } from "@orbit/ui/components/select-field";
import { Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { Switch } from "@orbit/ui/components/ui/switch";
import { Button } from "@orbit/ui/button";
import { ForecastTable } from "./forecast-table";
import { useForecastDrilldown } from "./use-forecast-drilldown";
import { request } from "../../../lib/api";

import type { ReportRequest } from "../use-statistics";
import { BarChart } from "../bar-chart";
import { forecastSeries, type Forecast } from "./series";
export function DueForecast({
  data,
  source,
  browse,
}: {
  data: StudyStatistics;
  source: ReportRequest["forecast"];
  browse: (query: string) => void;
}) {
  return (
    <Card role="region" className="stat-panel @container" aria-label="Due forecast">
      <Read
        source={source}
        fallback={<ForecastLoading />}
        failure={(error) => <FieldError>{error}</FieldError>}
      >
        {(fields) => (
          <ForecastChart
            key={data.scopeQuery}
            data={fields}
            search={data.scopeQuery}
            browse={browse}
          />
        )}
      </Read>
    </Card>
  );
}
function ForecastChart({
  data,
  search,
  browse,
}: {
  data: Forecast;
  search: string;
  browse: (query: string) => void;
}) {
  const drilldown = useForecastDrilldown(search, browse);
  const [state, patch] = useReducer(
    (
      state: { range: number; backlog?: boolean; table: boolean; error?: string },
      update: Partial<typeof state>,
    ) => ({ ...state, ...update }),
    { range: 31, table: false },
  );
  const backlog = state.backlog ?? data.showBacklog;
  const report = forecastSeries(data, state.range, backlog);
  async function changeBacklog(show: boolean, signal: AbortSignal) {
    patch({ error: undefined });
    try {
      await request("setForecastBacklog", { show }, signal);
      if (signal.aborted) return;
      patch({ backlog: show });
    } catch (error) {
      if (signal.aborted) return;
      patch({ error: error instanceof Error ? error.message : String(error) });
    }
  }
  return (
    <>
      <header>
        <h2>Due forecast</h2>
        <SelectField
          aria-label="Forecast period"
          value={state.range}
          onValueChange={(value) => patch({ range: Number(value) })}
          items={[
            { value: 31, label: "Next month" },
            { value: 90, label: "Next 3 months" },
            { value: 365, label: "Next year" },
            { value: 0, label: "All scheduled" },
          ]}
        />
        <Button
          variant="outline"
          size="sm"
          aria-label={state.table ? "Show forecast chart" : "Show forecast table"}
          onClick={() => patch({ table: !state.table })}
        >
          {state.table ? <ChartColumn /> : <Table2 />}
          <span className="@max-[380px]:sr-only">{state.table ? "Chart" : "Table"}</span>
        </Button>
      </header>
      {data.haveBacklog && (
        <Field orientation="horizontal">
          <FieldLabel htmlFor="forecast-backlog">Include overdue cards</FieldLabel>
          <Switch
            id="forecast-backlog"
            checked={backlog}

            changeAction={changeBacklog}
          />
        </Field>
      )}
      {state.error && <FieldError role="alert">{state.error}</FieldError>}
      {drilldown.error && <FieldError role="alert">{drilldown.error}</FieldError>}
      {state.table ? (
        <ForecastTable bars={report.bars} browse={drilldown.open} pending={drilldown.pending} />
      ) : (
        <BarChart
          bars={report.bars}
          series={["Scheduled cards"]}
          unit="cards due"
          title="Scheduled cards by due day"
        />
      )}
      <dl className="mt-auto grid grid-cols-4 gap-3 border-t pt-3 text-caption text-muted-foreground @max-[370px]:grid-cols-2">
        {[
          ["Total", report.total],
          ["Average / day", report.average],
          ["Due tomorrow", report.tomorrow],
          ["Daily load", data.dailyLoad],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="mt-1 text-sm font-medium text-foreground tabular-nums">
              {Number(value).toLocaleString()}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function ForecastLoading() {
  return (
    <div
      role="status"
      aria-label="Loading due forecast"
      className="grid min-h-48 content-start gap-4 py-3"
    >
      <Skeleton className="h-5 w-36" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
