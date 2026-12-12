import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import { Tabs } from "@orbit/ui/components/ui/tabs";
import { WorkspacePath } from "../workspace/workspace-path";
import { SelectField } from "@orbit/ui/components/select-field";
import { useReducer } from "react";
import { Layers2, Play } from "lucide-react";
import type { DeckRow, HourlyPeriod, StatisticsDays } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { useStatistics } from "./use-statistics";
import { CardDistributionsDialog } from "./card-distributions";
import { HourlyReviews } from "./hourly/hourly-reviews";
import { StatisticsReport } from "./statistics-report";
import { dateLabel } from "./series";
const scopeFieldLayout =
  "min-w-0 gap-1 @min-[620px]:w-auto @min-[620px]:flex-row @min-[620px]:items-center @min-[620px]:gap-2 @min-[620px]:*:w-auto";

interface ReportOptions {
  deckId?: number;
  days: StatisticsDays;
  hourlyPeriod?: HourlyPeriod;
  hourlyTable: boolean;
}
interface Props {
  decks: DeckRow[];
  initialDeck?: number;
  revision: number;
  desktop: boolean;
  study: (id: number) => void;
  browse: (query: string) => void;
}
export function Statistics({ decks, initialDeck, revision, desktop, study, browse }: Props) {
  const [{ deckId, days, hourlyPeriod, hourlyTable }, update] = useReducer(
    (state: ReportOptions, patch: Partial<ReportOptions>) => ({ ...state, ...patch }),
    { deckId: initialDeck, days: 30, hourlyTable: false },
  );
  const { data, error } = useStatistics(days, deckId, revision);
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
              title="Study deck"
              disabled={!deck.new && !deck.learning && !deck.review}
              onClick={() => study(deck.id)}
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
              onValueChange={(selectionValue) =>
                update({ deckId: selectionValue ? Number(selectionValue) : undefined })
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
              onValueChange={(selectionValue) =>
                update({ days: Number(selectionValue) as StatisticsDays, hourlyPeriod: undefined })
              }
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
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : data ? (
          <StatisticsReport
            key={String(deckId) + "-" + days}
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
        ) : (
          <p role="status" className="loading">
            Loading statistics…
          </p>
        )}
      </Tabs>
    </div>
  );
}
