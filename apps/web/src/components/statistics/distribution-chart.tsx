import { useReducer } from "react";
import type { CardDistributions } from "@orbit/contracts";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import { SelectField } from "@orbit/ui/components/select-field";
import { FieldError } from "@orbit/ui/components/ui/field";
import { Switch } from "@orbit/ui/components/ui/switch";
import { Progress } from "@orbit/ui/components/ui/progress";
import { request } from "../../lib/api";
import { distributionChoices, distributionRows, type Distribution } from "./distribution-series";
import { number, percent } from "./series";

import { ReviewCount } from "./review-count";
import { useDistributionDrilldown } from "./use-distribution-drilldown";

interface Options {
  /** Current presentation of the data. */
  view: Distribution;
  /** Plot inactive cards separately. */
  separate: boolean;
  /** Failure to report for the current operation. */
  error?: string;
}
interface DistributionChartProps {
  /** Snapshot used to render the distribution chart. */
  data: CardDistributions;
  /** Restricts which records the operation can affect. */
  scope: string;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
}

export function DistributionChart({ data, scope, browse }: DistributionChartProps) {
  const drilldown = useDistributionDrilldown(scope, browse);
  const [options, patch] = useReducer(
    (state: Options, update: Partial<Options>) => ({ ...state, ...update }),
    {
      view: "states",
      separate: data.separateInactive,
    },
  );
  async function setSeparate(separate: boolean, signal: AbortSignal) {
    patch({ error: undefined });
    try {
      await request("setGraphInactivePreference", { separate }, signal);
      if (signal.aborted) return;
      patch({ separate });
    } catch (e) {
      if (signal.aborted) return;
      patch({ error: e instanceof Error ? e.message : String(e) });
    }
  }
  const rows = distributionRows(data, options.view, options.separate);
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  const totalLabel = number(total) + (total === 1 ? " card" : " cards");
  return (
    <>
      <LabeledField label="Distribution" orientation="horizontal">
        {(id) => (
          <SelectField
            id={id}
            value={options.view}
            disabled={drilldown.pending}
            items={distributionChoices(data)}
            onValueChange={(value) => patch({ view: value as Distribution })}
          />
        )}
      </LabeledField>
      {options.view === "states" && (
        <LabeledField label="Separate suspended and buried cards" orientation="horizontal">
          {(id) => (
            <Switch
              id={id}
              checked={options.separate}
              disabled={drilldown.pending}
              changeAction={setSeparate}
            />
          )}
        </LabeledField>
      )}
      {(options.error || drilldown.error) && (
        <FieldError>{options.error || drilldown.error}</FieldError>
      )}
      {total ? (
        <div>
          <div className="mb-2 border-b pb-2 text-control font-medium">{totalLabel}</div>
          <dl className="grid grid-cols-[auto_minmax(1rem,1fr)_auto_auto] gap-x-3 gap-y-1">
            {rows.map(({ label, count, selection }) => (
              <div className="col-span-full grid grid-cols-subgrid items-center" key={label}>
                <dt>{label}</dt>
                <dd className="contents">
                  <Progress
                    aria-label={label}
                    aria-valuetext={number(count) + " of " + totalLabel}
                    value={(100 * count) / total}
                  />
                  <span className="text-right tabular-nums">
                    <ReviewCount
                      count={count}
                      label={"Browse cards · " + label}
                      onClick={() => drilldown.open(selection)}
                    />
                  </span>
                  <span className="text-right text-muted-foreground tabular-nums">
                    {percent(count, total)}
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <p role="status" className="text-muted-foreground">
          {options.view === "states"
            ? "This scope contains no cards."
            : "No cards in this scope have this scheduling value."}
        </p>
      )}
    </>
  );
}
