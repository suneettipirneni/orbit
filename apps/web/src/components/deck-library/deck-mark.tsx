import { Layers2 } from "lucide-react";
import { itemColor } from "../../lib/item-color";

export function DeckMark({ name }: { name: string }) {
  return (
    <span className="deck-mark" data-tone={itemColor(name)} aria-hidden="true">
      <Layers2 />
    </span>
  );
}
