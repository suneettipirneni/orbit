import { Button } from "@orbit/ui/button";
import { number } from "./series";

export type BrowseReviews = (startMs: number, lastDayStartMs: number, rating?: number) => void;

export function ReviewCount({
  count,
  label,
  onClick,
}: {
  count: number;
  label: string;
  onClick: () => void;
}) {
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
