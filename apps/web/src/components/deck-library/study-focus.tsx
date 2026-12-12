import { itemColor } from "../../lib/item-color";
import type { DeckRow } from "@orbit/contracts";
import { SessionCard } from "@orbit/ui/components/session-card";

export function StudyFocus({
  deck,
  study,
  createFirst,
}: {
  deck?: DeckRow;
  study: () => void;
  createFirst?: () => void;
}) {
  return (
    <SessionCard
      name={deck?.name}
      tone={deck && itemColor(deck.name)}
      count={deck ? deck.new + deck.learning + deck.review : 0}
      onStudy={study}
      onCreateFirst={createFirst}
    />
  );
}
