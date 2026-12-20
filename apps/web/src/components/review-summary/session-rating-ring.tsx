import type { ReviewSummary } from "@orbit/contracts";
import { Check, Pause } from "lucide-react";

interface SessionRatingRingProps extends Pick<ReviewSummary, "ratings" | "endedEarly"> {}

export function SessionRatingRing({ ratings, endedEarly }: SessionRatingRingProps) {
  const total = ratings.reduce((sum, count) => sum + count, 0);
  return (
    <span className="session-rating-ring" aria-hidden="true">
      <svg viewBox="0 0 48 48" className="session-rating-arcs">
        <circle className="rating-base" cx="24" cy="24" r="20" />
        {ratings.map((count, index) => {
          if (!count) return null;
          const length = (count / total) * 100;
          const preceding = ratings.slice(0, index).reduce((sum, value) => sum + value, 0);
          return (
            <circle
              key={index}
              cx="24"
              cy="24"
              r="20"
              pathLength="100"
              data-rating={index + 1}
              strokeDasharray={`${length} ${100 - length}`}
              strokeDashoffset={(-100 * preceding) / total}
            />
          );
        })}
      </svg>
      {endedEarly ? <Pause /> : <Check />}
    </span>
  );
}
