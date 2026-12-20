import { Button } from "@orbit/ui/button";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { RadioGroupItem } from "@orbit/ui/components/ui/radio-group";
import { ChevronDown, ChevronRight, Layers2 } from "lucide-react";
import type { MoveDestination } from "@orbit/contracts";

interface Props {
  /** Deck in scope for this operation. */
  deck: MoveDestination;
  /** Nesting level in the deck tree. */
  depth: number;
  /** Show path in the destination row. */
  showPath: boolean;
  /** Whether the nested content is visible. */
  expanded?: boolean;
  /** Switches the current selection or visibility. */
  toggle: () => void;
}
export function DestinationRow({ deck, depth, showPath, expanded, toggle }: Props) {
  const parts = deck.path.split("::");
  return (
    <div className="destination-row" style={{ paddingInlineStart: 4 + Math.min(depth, 6) * 12 }}>
      {expanded !== undefined ? (
        <Button
          variant="ghost"
          type="button"
          size="icon-xs"
          aria-label={(expanded ? "Collapse " : "Expand ") + deck.path}
          aria-expanded={expanded}
          onClick={toggle}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
        </Button>
      ) : (
        <span className="destination-spacer" aria-hidden="true" />
      )}
      <FieldLabel
        className="destination-option"
        htmlFor={"destination-" + deck.id}
        title={deck.path}
      >
        <RadioGroupItem value={deck.id} aria-label={deck.path} id={"destination-" + deck.id} />
        <Layers2 />
        <span>{showPath ? parts.join(" / ") : parts.at(-1)}</span>
        <small>{deck.count.toLocaleString()}</small>
      </FieldLabel>
    </div>
  );
}
