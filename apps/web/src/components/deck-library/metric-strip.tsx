import type { DeckRow, Library } from "@orbit/contracts";
import { number, sum } from "../statistics/series";

export function MetricStrip({ decks, library }: { decks: DeckRow[]; library: Library }) {
  const mix = (["new", "learning", "review"] as const).map((key) => ({
    key,
    count: sum(decks.map((deck) => deck[key])),
  }));
  const total = sum(mix.map((phase) => phase.count));
  return (
    <section className="study-metrics" aria-label="Today's collection totals">
      <h2>Today</h2>
      <div className="metric-today">
        <article>
          Available <strong>{number(total)}</strong>
        </article>
        <article>
          <span>
            Reviewed<span className="metric-period"> today</span>
          </span>{" "}
          <strong>{number(library.reviewed)}</strong>
        </article>
        <article>
          Study time{" "}
          <strong>
            {number(library.reviewMinutes)} <span>min</span>
          </strong>
        </article>
      </div>
      {total > 0 && (
        <div className="metric-mix">
          <div className="phase-bar" aria-hidden="true">
            {mix
              .filter(({ count }) => count > 0)
              .map(({ key, count }) => (
                <i key={key} data-phase={key} style={{ flex: count }} />
              ))}
          </div>
          {mix
            .filter(({ count }) => count > 0)
            .map(({ key, count }) => (
              <span key={key}>
                <i data-phase={key} />
                {number(count)} {key}
              </span>
            ))}
        </div>
      )}
    </section>
  );
}
