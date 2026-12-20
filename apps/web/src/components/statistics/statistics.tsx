import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import { Tabs } from "@orbit/ui/components/ui/tabs";
import { WorkspacePath } from "../workspace/workspace-path";
import { SelectField } from "@orbit/ui/components/select-field";
import { useReducer, use } from "react";

import { Layers2, Play } from "lucide-react";
import type { DeckRow, HourlyPeriod, StatisticsDays } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import type { ReportRequest } from "./use-statistics";
import { CardDistributionsDialog } from "./card-distributions";
import { HourlyReviews } from "./hourly/hourly-reviews";
import { StatisticsReport } from "./statistics-report";
import { dateLabel } from "./series";
const scopeFieldLayout =
  "min-w-0 gap-1 @min-[620px]:w-auto @min-[620px]:flex-row @min-[620px]:items-center @min-[620px]:gap-2 @min-[620px]:*:w-auto";

interface ReportOptions {
  /** Period used to aggregate hourly reviews. */
  hourlyPeriod?: HourlyPeriod;
  /** Include a breakdown by hour. */
  hourlyTable: boolean;
}
interface Props {
  /** Decks included in this statistics. */
  decks: DeckRow[];
  /** Details returned by the latest check. */
  report: ReportRequest;
  /** Applies the new report. */
  changeReport: (days: StatisticsDays, deckId?: number) => void;
  /** Version used to detect changes to the statistics. */
  revision: number;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Starts a review session. */
  study: (id: number) => void;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
}
export function Statistics({
  decks,
  report,
  changeReport,
  revision,
  desktop,
  study,
  browse,
}: Props) {
  const [{ hourlyPeriod, hourlyTable }, update] = useReducer(
    (state: ReportOptions, patch: Partial<ReportOptions>) => ({ ...state, ...patch }),
    { hourlyTable: false },
  );
  const { days, deckId } = report;
  const { data, error } = use(report.source);
  const deck = decks.find((d) => d.id === deckId);
  return (
    <div className="content statistics">
      <WorkspacePath title="Statistics">
        <div className="actions @max-[400px]:[&_button]:size-8 @max-[400px]:[&_button]:p-0">
          <CardDistributionsDialog
            browse={browse}
            search={data?.scopeQuery}
            deck={deck?.name ?? "All decks"}
            revision={revision}
          />
          {desktop && deck ? (
            <Button
              data-study=""
              title="Study deck"
              disabled={!deck.new && !deck.learning && !deck.review}
              action={() => study(deck.id)}
            >
              <Play />
              <span className="@max-[400px]:sr-only">Study deck</span>
            </Button>
          ) : (
            <Button
              title="Browse cards"
              disabled={!data}
              onClick={() => data && browse(data.scopeQuery)}
            >
              <Layers2 />
              <span className="@max-[400px]:sr-only">Browse cards</span>
            </Button>
          )}
        </div>
      </WorkspacePath>
      <div className="stat-filters">
        <LabeledField label="Deck scope" className={scopeFieldLayout}>
          {(id) => (
            <SelectField
              id={id}
              value={deckId ?? ""}
              changeAction={(selectionValue) =>
                changeReport(days, selectionValue ? Number(selectionValue) : undefined)
              }
              items={[
                { label: "All decks", value: "" },
                ...(decks.map((d) => ({ label: "　".repeat(d.depth) + d.name, value: d.id })) ??
                  []),
              ]}
            />
          )}
        </LabeledField>
        <LabeledField label="Date range" className={scopeFieldLayout}>
          {(id) => (
            <SelectField
              id={id}
              value={days}
              changeAction={(selectionValue) => {
                update({ hourlyPeriod: undefined });
                changeReport(Number(selectionValue) as StatisticsDays, deckId);
              }}
              items={[7, 30, 365].map((n) => ({ label: "Last " + n + " days", value: n }))}
            />
          )}
        </LabeledField>
        {data && (
          <span>
            {dateLabel(data.history[0].date)} –{" "}
            {dateLabel(data.history.at(-1)!.date, {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </span>
        )}
      </div>
      <Tabs defaultValue="daily" className="isolate gap-0">
        {!data ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          <StatisticsReport
            key={String(deckId) + "-" + days}
            forecast={report.forecast}
            data={data}
            hourly={
              <HourlyReviews
                search={data.scopeQuery}
                days={hourlyPeriod ?? days}
                table={hourlyTable}
                setDays={(hourlyPeriod) => update({ hourlyPeriod })}
                setTable={(hourlyTable) => update({ hourlyTable })}
                revision={revision}
              />
            }
            deckId={deckId}
            browse={browse}
          />
        )}
      </Tabs>
    </div>
  );
}
