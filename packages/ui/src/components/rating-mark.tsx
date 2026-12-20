import { RotateCcw, Minus, Check, ChevronsUp } from "lucide-react";

const ratings = [
  { label: "Again", Icon: RotateCcw },
  { label: "Hard", Icon: Minus },
  { label: "Good", Icon: Check },
  { label: "Easy", Icon: ChevronsUp },
] as const;

export type Rating = 1 | 2 | 3 | 4;
export const ratingValues = [1, 2, 3, 4] as const;
export function ratingName(value: Rating) {
  return ratings[value - 1].label;
}

interface RatingMarkProps {
  /** Current value presented by the control. */
  value: Rating;
}

export function RatingMark({ value }: RatingMarkProps) {
  const { Icon } = ratings[value - 1];
  return (
    <span className="rating-mark" data-rating={value} aria-hidden="true">
      <Icon className="size-3.5" strokeWidth={2.25} />
    </span>
  );
}
