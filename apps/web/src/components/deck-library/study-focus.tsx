import { itemColor } from "../../lib/item-color";
import type { DeckRow } from "@orbit/contracts";
import { SessionCard } from "@orbit/ui/components/session-card";

export function StudyFocus({
  deck,
  deckPath,
  study,
}: {
  deck?: DeckRow;
  deckPath?: string;
  study: () => void;
}) {
  return (
    <SessionCard
      name={deck?.name}
      tone={deck && itemColor(deckPath ?? deck.name)}
      count={deck ? deck.new + deck.learning + deck.review : 0}
      onStudy={study}
    />
  );
}
