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

function ratingPercent(value: number, total: number) {
  const percent = Math.round((value * 100) / total);
  if (percent === 0 && value > 0) return "<1%";
  if (percent === 100 && value < total) return ">99%";
  return percent + "%";
}

export function RatingDistribution({ ratings, pending, browse }: RatingDistributionProps) {
  const total = ratings.reduce((sum, count) => sum + count, 0);
  return (
    <section className="summary-ratings" aria-labelledby="ratings-title">
      <header className="flex items-center justify-between gap-2 pl-3">
        <h2 id="ratings-title">Ratings</h2>
        <Button
          variant="ghost"
          size="sm"
          className="px-3"
          disabled={pending}
          onClick={() => browse()}
        >
          Browse cards <ArrowUpRight />
        </Button>
      </header>
      <dl className="rating-distribution">
        {ratings.map((value, index) => {
          const rating = ratingValues[index];
          const label = ratingName(rating);
          return (
            <div key={label} data-rating={rating}>
              <dt>
                <RatingMark value={rating} />
                {label}
              </dt>
              <dd>
                <Progress value={value} max={total} aria-label={label + " ratings"} />
                <span className="rating-percent text-caption text-muted-foreground">
                  {ratingPercent(value, total)}
                </span>
                <span>{value.toLocaleString()}</span>
                {value > 0 && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="after:absolute after:inset-0 after:rounded-md"
                    disabled={pending}
                    aria-label={"Browse cards rated " + label}
                    onClick={() => browse(rating)}
                  >
                    <ArrowUpRight className="size-3.5" />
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
