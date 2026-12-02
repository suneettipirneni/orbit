import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { ChevronRight } from "lucide-react";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { dueLabel } from "../card-browser/grid/columns";

function load(query: string) {
  return request("browseCards", {
    query: "(" + query + ") is:review -is:suspended -is:buried",
    scope: "all",
    page: 0,
    pageSize: 4,
    includeRetrievability: false,
    sort: { column: "due", direction: "asc" },
  });
}

export function ScheduledCards({
  query,
  revision,
  open,
}: {
  query: string;
  revision: number;
  open: (id: number) => void;
}) {
  const { fields, error } = useBrowserDetails(load, query, revision);
  const cards = fields?.rows ?? [];
  const groups = new Map<string, typeof cards>();
  for (const card of cards) {
    const date = dueLabel(card);
    const group = groups.get(date);
    if (group) group.push(card);
    else groups.set(date, [card]);
  }
  return (
    <section className="scheduled-list">
      <h3>Scheduled cards</h3>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : !fields ? (
        <p role="status">Loading cards…</p>
      ) : !fields.total ? (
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
      )}
    </section>
  );
}
