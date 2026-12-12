import { StudyDays } from "./study-days";
import { PhaseBar } from "@orbit/ui/components/phase-bar";
import { Layers2, CircleCheck, Clock3 } from "lucide-react";
import type { DeckRow, Library, StudyDay } from "@orbit/contracts";
import { number, sum } from "../statistics/series";

export function MetricStrip({
  decks,
  library,
  history,
}: {
  decks: DeckRow[];
  library: Library;
  history?: StudyDay[];
}) {
  const counts = {
    new: sum(decks.map((deck) => deck.new)),
    learning: sum(decks.map((deck) => deck.learning)),
    review: sum(decks.map((deck) => deck.review)),
  };
  const total = counts.new + counts.learning + counts.review;
  return (
    <section className="study-metrics" aria-label="Today's collection totals">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2>Today</h2>
        {history && <StudyDays history={history} />}
      </header>
      <div className="metric-today">
        <article>
          <span>
            <Layers2 className="text-primary" />
            Available
          </span>{" "}
          <strong>{number(total)}</strong>
        </article>
        <article>
          <span>
            <CircleCheck className="text-(--phase-review)" />
            Reviewed<span className="metric-period"> today</span>
          </span>{" "}
          <strong>{number(library.reviewed)}</strong>
        </article>
        <article>
          <span>
            <Clock3 className="text-(--icon-templates)" />
            Study time
          </span>{" "}
          <strong>
            {library.reviewed > 0 && !library.reviewMinutes ? "<1" : number(library.reviewMinutes)}{" "}
            <span>min</span>
          </strong>
        </article>
      </div>
      {total > 0 && (
        <div className="metric-mix">
          <PhaseBar counts={counts} />
          {Object.entries(counts)
            .filter(([, count]) => count > 0)
            .map(([key, count]) => (
              <span key={key} className="phase-label">
                <i data-phase={key} />
                {number(count)} {key}
              </span>
            ))}
        </div>
      )}
    </section>
  );
}
