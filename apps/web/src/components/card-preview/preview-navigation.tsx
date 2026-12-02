import { ButtonGroup, ButtonGroupText } from "@orbit/ui/components/ui/button-group";
import { Button } from "@orbit/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function PreviewNavigation({
  index,
  total,
  moving,
  move,
}: {
  index: number;
  total: number;
  moving: boolean;
  move: (direction: number) => void;
}) {
  return (
    <nav className="mr-auto" aria-label="Preview cards">
      <ButtonGroup aria-label="Card navigation">
        <Button
          variant="outline"
          size="sm"
          aria-label="Previous card"
          title="Previous card"
          disabled={moving || index === 0}
          onClick={() => move(-1)}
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
          onClick={() => move(1)}
        >
          <span className="max-[480px]:hidden">Next</span>
          <ChevronRight />
        </Button>
      </ButtonGroup>
    </nav>
  );
}
