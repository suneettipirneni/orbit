import { useReducer } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { SelectField } from "@orbit/ui/components/select-field";
import { Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { Switch } from "@orbit/ui/components/ui/switch";
import { Button } from "@orbit/ui/button";
import { ForecastTable } from "./forecast-table";
import { useForecastDrilldown } from "./use-forecast-drilldown";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../../card-browser/use-note-fields";
import { BarChart } from "../bar-chart";
import { forecastSeries, type Forecast } from "./series";
const load = (search: string) => request("dueForecast", { search });
export function DueForecast({
  data,
  browse,
}: {
  data: StudyStatistics;
  browse: (query: string) => void;
}) {
  const { fields, error } = useBrowserDetails(load, data.scopeQuery, data);
  return (
    <section className="stat-panel" aria-label="Due forecast">
      {error ? (
        <FieldError>{error}</FieldError>
      ) : fields ? (
        <ForecastChart
          key={data.scopeQuery}
          data={fields}
          search={data.scopeQuery}
          browse={browse}
        />
      ) : (
        <p role="status">Loading due forecast…</p>
      )}
    </section>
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
      state: { range: number; backlog?: boolean; saving: boolean; table: boolean; error?: string },
      update: Partial<typeof state>,
    ) => ({ ...state, ...update }),
    { range: 31, saving: false, table: false },
  );
  const backlog = state.backlog ?? data.showBacklog;
  const report = forecastSeries(data, state.range, backlog);
  async function changeBacklog(show: boolean) {
    patch({ saving: true, error: undefined });
    try {
      await request("setForecastBacklog", { show });
      patch({ backlog: show });
    } catch (error) {
      patch({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      patch({ saving: false });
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
      </header>
      {data.haveBacklog && (
        <Field orientation="horizontal">
          <FieldLabel htmlFor="forecast-backlog">Include overdue cards</FieldLabel>
          <Switch
            id="forecast-backlog"
            checked={backlog}
            disabled={state.saving}
            onCheckedChange={changeBacklog}
          />
        </Field>
      )}
      {state.error && <FieldError role="alert">{state.error}</FieldError>}
      {drilldown.error && <FieldError role="alert">{drilldown.error}</FieldError>}
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={state.table}
        onClick={() => patch({ table: !state.table })}
      >
        {state.table ? "Show forecast chart" : "Show forecast table"}
      </Button>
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
      <dl className="grid grid-cols-4 gap-3 text-xs text-muted-foreground">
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
