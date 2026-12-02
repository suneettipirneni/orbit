import { Progress } from "@orbit/ui/components/ui/progress";
import { Button } from "@orbit/ui/button";
import { ArrowUpRight } from "lucide-react";
import type { ReviewSummary } from "@orbit/contracts";
const labels = ["Again", "Hard", "Good", "Easy"];
export function RatingDistribution({
  ratings,
  pending,
  browse,
}: {
  ratings: ReviewSummary["ratings"];
  pending: boolean;
  browse: (rating?: number) => void;
}) {
  const total = ratings.reduce((sum, count) => sum + count, 0);
  return (
    <section className="summary-ratings" aria-labelledby="ratings-title">
      <header className="flex items-center justify-between gap-2">
        <h2 id="ratings-title">Ratings</h2>
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => browse()}>
          Browse cards <ArrowUpRight />
        </Button>
      </header>
      <dl className="rating-distribution">
        {ratings.map((value, index) => (
          <div
            key={labels[index]}
            data-rating={index + 1}
            onClick={(e) => {
              if (!pending && value && !(e.target as Element).closest("button")) browse(index + 1);
            }}
          >
            <dt>{labels[index]}</dt>
            <dd>
              <Progress value={value} max={total} aria-label={labels[index] + " ratings"} />
              <span>{value}</span>
              {value > 0 && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  disabled={pending}
                  aria-label={"Browse cards rated " + labels[index]}
                  onClick={() => browse(index + 1)}
                >
                  <ArrowUpRight />
                </Button>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
