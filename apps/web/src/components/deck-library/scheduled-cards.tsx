import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { ChevronRight } from "lucide-react";
import { request } from "../../lib/api";
import { useAsyncRead } from "@orbit/react-hooks";
import { dueLabel } from "../card-browser/grid/columns";

function load(query: string, signal?: AbortSignal) {
  return request(
    "browseCards",
    {
      query: "(" + query + ") is:review -is:suspended -is:buried",
      scope: "all",
      page: 0,
      pageSize: 4,
      includeRetrievability: false,
      sort: { column: "due", direction: "asc" },
    },
    signal,
  );
}

// Keep the read in the library Activity, above the transient details panel.
export function useScheduledCards(query: string, revision: number, enabled: boolean) {
  return useAsyncRead(load, query, revision, { enabled, reuseOnResume: true }).source;
}

interface ScheduledCardsProps {
  /** Read started by the owner for this view. */
  source: ReturnType<typeof useScheduledCards>;
  /** Opens the requested item. */
  open: (id: number) => void;
}

export function ScheduledCards({ source, open }: ScheduledCardsProps) {
  return (
    <section className="scheduled-list">
      <h3>Scheduled cards</h3>
      <Read
        source={source}
        fallback={<SkeletonRows aria-label="Loading cards" rows={5} />}
        failure={(error) => (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      >
        {(fields) => {
          const cards = fields.rows;
          const groups = new Map<string, typeof cards>();
          for (const card of cards) {
            const date = dueLabel(card);
            const group = groups.get(date);
            if (group) group.push(card);
            else groups.set(date, [card]);
          }
          return !fields.total ? (
            <p>No scheduled reviews in this deck.</p>
          ) : (
            [...groups].map(([date, cards]) => (
              <div className="scheduled-day" key={date}>
                <h4>{date}</h4>
                <ul>
                  {cards.map((card) => (
                    <li key={card.id}>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-auto min-h-7 w-full justify-start px-1 py-1 text-left whitespace-normal"
                        onClick={() => open(card.id)}
                        aria-label={"Browse card: " + card.question}
                      >
                        <span className="min-w-0 flex-1">{card.question}</span>
                        <ChevronRight data-icon="inline-end" aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          );
        }}
      </Read>
    </section>
  );
}
