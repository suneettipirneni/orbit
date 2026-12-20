import { Progress } from "@orbit/ui/components/ui/progress";
import { Button } from "@orbit/ui/button";
import { ArrowUpRight } from "lucide-react";
import type { ReviewSummary } from "@orbit/contracts";
import { ratingValues, ratingName, RatingMark } from "@orbit/ui/components/rating-mark";
interface RatingDistributionProps {
  /** Answer counts by grade. */
  ratings: ReviewSummary["ratings"];
  /** Whether the current action is waiting for completion. */
  pending: boolean;
  /** Opens the matching cards in the browser. */
  browse: (rating?: number) => void;
}

export function RatingDistribution({ ratings, pending, browse }: RatingDistributionProps) {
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
        {ratings.map((value, index) => {
          const rating = ratingValues[index];
          const label = ratingName(rating);
          return (
            <div
              key={label}
              data-rating={index + 1}
              onClick={(e) => {
                if (!pending && value && !(e.target as Element).closest("button"))
                  browse(index + 1);
              }}
            >
              <dt>
                <RatingMark value={rating} />
                {label}
              </dt>
              <dd>
                <Progress value={value} max={total} aria-label={label + " ratings"} />
                <span>{value}</span>
                {value > 0 && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    disabled={pending}
                    aria-label={"Browse cards rated " + label}
                    onClick={() => browse(index + 1)}
                  >
                    <ArrowUpRight />
                  </Button>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
