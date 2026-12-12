import { DeckCover } from "@orbit/ui/components/deck-cover";
import { itemColor } from "../../lib/item-color";

export function DeckMark({ name }: { name: string }) {
  return <DeckCover mini tone={itemColor(name)} />;
}
