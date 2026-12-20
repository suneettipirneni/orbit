import type { ReviewEvent } from "@orbit/contracts";
import { Badge } from "@orbit/ui/components/ui/badge";

const labels = ["", "Again", "Hard", "Good", "Easy"];

interface ReviewRatingProps {
  /** Event emitted by the host. */
  event: ReviewEvent;
}

export function ReviewRating({ event }: ReviewRatingProps) {
  const label = labels[event.rating];
  if (!label) return <span className="text-caption text-muted-foreground">{event.kind}</span>;
  return (
    <Badge
      variant="ghost"
      className="min-w-13 bg-[color-mix(in_srgb,currentColor_11%,transparent)] text-[color-mix(in_srgb,var(--rating-ink)_82%,var(--color-ink))]"
      title={event.kind}
      data-rating={event.rating}
    >
      {label}
    </Badge>
  );
}
