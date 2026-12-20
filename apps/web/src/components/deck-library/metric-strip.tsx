import { StudyDays } from "./study-days";
import { ActivitySparkline } from "../statistics/activity-sparkline";
import { CircleCheck, Clock3 } from "lucide-react";
import type { DeckRow, Library, StudyDay } from "@orbit/contracts";
import { number, sum } from "../statistics/series";

interface MetricStripProps {
  /** Decks included in this metric strip. */
  decks: DeckRow[];
  /** Snapshot of the active deck library. */
  library: Library;
  /** Review activity grouped by study day. */
  history?: StudyDay[];
}

export function MetricStrip({ decks, library, history }: MetricStripProps) {
  const counts = {
    new: sum(decks.map((deck) => deck.new)),
    learning: sum(decks.map((deck) => deck.learning)),
    review: sum(decks.map((deck) => deck.review)),
  };
  const total = counts.new + counts.learning + counts.review;
  const endNew = total ? counts.new / total : 0;
  const endLearning = total ? (counts.new + counts.learning) / total : 0;
  return (
    <section className="study-metrics" aria-label="Today's collection totals">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2>Today</h2>
        {history && <StudyDays history={history} />}
      </header>
      <div className="metric-today">
        <article className="metric-available">
          <div className="queue-ring" data-large={total >= 10000 || undefined}>
            <span
              aria-hidden="true"
              style={
                total
                  ? {
                      background: `conic-gradient(var(--phase-new) ${endNew}turn, var(--phase-learning) ${endNew}turn ${endLearning}turn, var(--phase-review) ${endLearning}turn)`,
                    }
                  : undefined
              }
            />
            <strong>{number(total)}</strong>
            Available
          </div>
          {total > 0 && (
            <div className="metric-mix">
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
        </article>
        <article className="metric-reviewed">
          <span>
            <CircleCheck />
            Reviewed<span className="sr-only"> today</span>
          </span>{" "}
          <strong>{number(library.reviewed)}</strong>
          {history && <ActivitySparkline history={history} measure="answers" />}
        </article>
        <article className="metric-time">
          <span>
            <Clock3 />
            Study time
          </span>{" "}
          <strong>
            {library.reviewed > 0 && !library.reviewMinutes ? "<1" : number(library.reviewMinutes)}{" "}
            <span>min</span>
          </strong>
          {history && <ActivitySparkline history={history} measure="milliseconds" />}
        </article>
      </div>
    </section>
  );
}
