import type { DeckRow, Library, StudyStatistics } from "@orbit/contracts";
import { ActivitySparkline } from "../statistics/activity-sparkline";
import { number, sum } from "../statistics/series";

export function MetricStrip({
  decks,
  library,
  stats,
}: {
  decks: DeckRow[];
  library: Library;
  stats?: StudyStatistics;
}) {
  const mix = (["new", "learning", "review"] as const).map((key) => ({
    key,
    count: sum(decks.map((deck) => deck[key])),
  }));
  const total = sum(mix.map((phase) => phase.count));
  return (
    <section className="study-metrics" aria-label="Today's collection totals">
      <article className="study-metric">
        <header className="mb-2 text-xs font-medium text-muted-foreground">Available today</header>
        <div>
          <div className="metric-reading flex items-center justify-between gap-3">
            <strong>{number(total)}</strong>
            <div className="metric-mix" aria-hidden="true">
              {mix.map(({ key, count }) => (
                <i
                  key={key}
                  data-phase={key}
                  style={{ width: (100 * count) / Math.max(1, total) + "%" }}
                />
              ))}
            </div>
          </div>
          <p className="mt-2 flex flex-wrap gap-x-2 text-caption text-muted-foreground">
            {mix
              .filter(({ count }) => count > 0)
              .map(({ key, count }) => (
                <span className="inline-flex items-center gap-1" key={key}>
                  <i className="size-1.5 rounded-full" data-phase={key} />
                  {number(count)} {key}
                </span>
              ))}
          </p>
        </div>
      </article>
      <article className="study-metric">
        <header className="mb-2 text-xs font-medium text-muted-foreground">Reviewed today</header>
        <div>
          <div className="metric-reading flex items-center justify-between gap-3">
            <strong>{number(library.reviewed)}</strong>
            {stats && <ActivitySparkline history={stats.history} measure="answers" />}
          </div>
          <p className="mt-2 text-caption text-muted-foreground">
            {stats
              ? number(sum(stats.history.flatMap((day) => day.answers))) + " this week"
              : "Today's completed answers"}
          </p>
        </div>
      </article>
      <article className="study-metric">
        <header className="mb-2 text-xs font-medium text-muted-foreground">Time today</header>
        <div>
          <div className="metric-reading flex items-center justify-between gap-3">
            <strong>
              {number(library.reviewMinutes)} <small>min</small>
            </strong>
            {stats && <ActivitySparkline history={stats.history} measure="milliseconds" />}
          </div>
          <p className="mt-2 text-caption text-muted-foreground">
            {stats
              ? number(Math.round(sum(stats.history.flatMap((day) => day.milliseconds)) / 60000)) +
                " min this week"
              : "Time spent reviewing"}
          </p>
        </div>
      </article>
    </section>
  );
}
