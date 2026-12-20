import { Badge } from "@orbit/ui/components/ui/badge";
import type { Commands } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { ArrowUpRight, History } from "lucide-react";
import { ReviewRating } from "../card-info/review-rating";
import { date, interval, seconds, time } from "../card-info/format";

interface InspectorHistoryProps {
  /** Card being displayed or edited. */
  card: Commands["cardInspector"]["output"];
  /** Handles the info event. */
  onInfo: () => void;
}

export function InspectorHistory({ card, onInfo }: InspectorHistoryProps) {
  return (
    <section
      aria-label="Review history"
      className="@container/history mt-4 border-t border-line pt-3"
    >
      <header className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h3 className="text-section">Review history</h3>
          <Badge variant="outline">
            {card.logCount}
            <span className="sr-only"> entries</span>
          </Badge>
        </div>
        <Button
          variant="ghost"
          size="sm"
          data-workspace-command="browser-card-info"
          onClick={onInfo}
          title="Card info"
        >
          <span className="history-action-label">Card info</span>
          <ArrowUpRight aria-hidden="true" />
        </Button>
      </header>
      {(card.reviews > 0 || card.intervalDays > 0 || card.lapses > 0) && (
        <dl className="mb-2 grid grid-cols-2 gap-4 text-control [&>div]:flex [&>div]:flex-wrap [&>div]:justify-between [&>div]:gap-1 [&_dt]:text-muted-foreground [&_dd]:font-medium [&_dd]:tabular-nums">
          <div>
            <dt>Lapses</dt>
            <dd>{card.lapses}</dd>
          </div>
          <div>
            <dt>Interval</dt>
            <dd>{interval(card.intervalDays * 86400)}</dd>
          </div>
        </dl>
      )}
      {card.log.length > 0 ? (
        <ul className="grid grid-cols-[minmax(0,1fr)_auto_minmax(2.5rem,auto)] gap-x-2 divide-y divide-divider">
          {card.log.map((row) => (
            <li
              className="col-span-full grid min-h-8 grid-cols-subgrid items-center text-control tabular-nums"
              key={row.timestamp + "-" + row.rating}
            >
              <time
                dateTime={new Date(row.timestamp * 1000).toISOString()}
                title={time(row.timestamp)}
              >
                {date(row.timestamp)}
                <span className="ml-2 hidden text-caption text-muted-foreground @min-[290px]/history:inline">
                  {time(row.timestamp)}
                </span>
              </time>
              <ReviewRating event={row} />
              <small className="text-right text-caption text-muted-foreground">
                {row.rating || row.seconds ? seconds(row.seconds) : "—"}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2 py-2 text-control text-muted-foreground">
          <History aria-hidden="true" className="size-3.5" />
          No recorded reviews.
        </p>
      )}
    </section>
  );
}
