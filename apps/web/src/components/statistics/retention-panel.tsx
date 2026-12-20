import { ProgressRing } from "@orbit/ui/components/progress-ring";
import type { StudyStatistics } from "@orbit/contracts";
import { number, percent, sum } from "./series";

interface RetentionPanelProps {
  /** Policy used to keep historical copies. */
  retention: StudyStatistics["retention"];
}

export function RetentionPanel({ retention }: RetentionPanelProps) {
  const { young, mature } = retention;
  const passed = young[0] + mature[0],
    eligible = sum(young) + sum(mature);
  const cohorts = [
    ["Young", "Under 21 days", young],
    ["Mature", "21 days or more", mature],
  ] as const;
  return (
    <section className="retention-panel min-w-0 border-t border-line py-3 @min-[900px]:border-t-0 @min-[900px]:border-l @min-[900px]:pl-7">
      <h2 className="text-object">True retention</h2>
      <div className="mt-4 grid items-center gap-5 @min-[540px]:@max-[900px]:grid-cols-2">
        <div className="grid justify-items-center gap-3 text-center">
          <ProgressRing value={passed} total={eligible}>
            <strong className="text-metric">{percent(passed, eligible)}</strong>
          </ProgressRing>
          <p className="text-caption text-muted-foreground">
            {eligible
              ? number(passed) + " passed of " + number(eligible) + " eligible reviews"
              : "No eligible reviews"}
          </p>
        </div>
        <dl className="grid gap-3">
          {cohorts.map(([label, interval, counts]) => {
            const total = sum(counts);
            return (
              <div className="grid grid-cols-[1fr_auto] gap-2 border-t pt-3" key={label}>
                <dt className="text-control font-semibold">
                  {label}
                  <span className="block text-caption font-normal text-muted-foreground">
                    {interval}
                  </span>
                </dt>
                <dd className="contents">
                  <strong className="text-section tabular-nums">{percent(counts[0], total)}</strong>
                  <div
                    className="col-span-full h-1.5 overflow-hidden rounded-full bg-muted"
                    aria-hidden="true"
                  >
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: total ? (100 * counts[0]) / total + "%" : 0 }}
                    />
                  </div>
                  <span className="col-span-full text-caption text-muted-foreground tabular-nums">
                    {total
                      ? number(counts[0]) + " of " + number(total) + " passed"
                      : "No eligible reviews"}
                  </span>
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}
