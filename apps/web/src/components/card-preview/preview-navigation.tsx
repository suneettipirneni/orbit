import { ButtonGroup, ButtonGroupText } from "@orbit/ui/components/ui/button-group";
import { Button } from "@orbit/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PreviewNavigationProps {
  /** Zero-based position in the containing list. */
  index: number;
  /** Total number of matching items. */
  total: number;
  /** Whether a move is in progress. */
  moving: boolean;
  /** Moves the selection to its new location. */
  move: (direction: number) => void;
}

export function PreviewNavigation({ index, total, moving, move }: PreviewNavigationProps) {
  return (
    <nav className="mr-auto" aria-label="Preview cards">
      <ButtonGroup aria-label="Card navigation">
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous card"
          title="Previous card"
          disabled={moving || index === 0}
          action={() => move(-1)}
        >
          <ChevronLeft />
          <span className="max-[480px]:hidden">Previous</span>
        </Button>
        <ButtonGroupText aria-live="polite">
          {(index + 1).toLocaleString()} of {total.toLocaleString()}
        </ButtonGroupText>
        <Button
          variant="outline"
          size="sm"
          aria-label="Next card"
          title="Next card"
          disabled={moving || index + 1 === total}
          action={() => move(1)}
        >
          <span className="max-[480px]:hidden">Next</span>
          <ChevronRight />
        </Button>
      </ButtonGroup>
    </nav>
  );
}
