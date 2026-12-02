import type { CardGridRow } from "@orbit/contracts";
import { gridValue } from "./columns";

export function DueCell({ card, showState }: { card: CardGridRow; showState: boolean }) {
  const label = gridValue(card, "due");
  if (!showState || card.state !== "New" || card.dueDate !== null || card.duePosition === null)
    return label;
  return (
    <>
      <span className="@max-[360px]:sr-only">{label}</span>
      <span className="hidden @max-[360px]:inline" aria-hidden="true">
        #{card.duePosition}
      </span>
    </>
  );
}
