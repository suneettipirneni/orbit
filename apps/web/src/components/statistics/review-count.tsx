import { Button } from "@orbit/ui/button";
import { number } from "./series";

export type BrowseReviews = (startMs: number, lastDayStartMs: number, rating?: number) => void;

interface ReviewCountProps {
  /** Number of items represented by this entry. */
  count: number;
  /** Human-readable text identifying this control. */
  label: string;
  /** Handles activation of the control. */
  onClick: () => void;
}

export function ReviewCount({ count, label, onClick }: ReviewCountProps) {
  return count ? (
    <Button
      variant="link"
      size="xs"
      className="min-w-5 justify-end px-0"
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      {number(count)}
    </Button>
  ) : (
    <>0</>
  );
}
