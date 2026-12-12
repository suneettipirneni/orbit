import { Badge } from "@orbit/ui/components/ui/badge";
import type { CardInfo } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { ArrowUpRight } from "lucide-react";
import { date, interval, seconds } from "../card-info/format";

export function InspectorHistory({ card, onInfo }: { card: CardInfo; onInfo: () => void }) {
  return (
    <section aria-label="Review history" className="mt-4 border-t border-line pt-3">
      <header className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <h3 className="text-section">Review history</h3>
          <Badge variant="outline">
            {card.reviews}
            <span className="sr-only"> reviews</span>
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
      {card.log.length > 0 ? (
        <ul className="divide-y divide-divider">
          {card.log.slice(0, 8).map((row) => (
            <li
              className="grid min-h-8 grid-cols-[minmax(0,1fr)_auto_2.5rem] items-center gap-2 text-control tabular-nums"
              key={row.timestamp + "-" + row.rating}
            >
              <time>{date(row.timestamp)}</time>
              <span
                className="inline-flex items-center gap-1.5 text-caption font-medium text-[var(--rating-ink)]"
                data-rating={row.rating}
              >
                {row.rating >= 1 && row.rating <= 4 && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-[var(--rating-color)]"
                  />
                )}
                {["", "Again", "Hard", "Good", "Easy"][row.rating] || row.kind}
              </span>
              <small className="text-right text-caption text-muted-foreground">
                {seconds(row.seconds)}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-control text-muted-foreground">No recorded reviews.</p>
      )}
    </section>
  );
}
