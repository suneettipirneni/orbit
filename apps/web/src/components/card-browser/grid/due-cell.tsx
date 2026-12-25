import type { CardGridRow } from "@orbit/contracts";
import { gridValue } from "./columns";

interface DueCellProps {
  /** Card being displayed or edited. */
  card: CardGridRow;
  /** Whether the row already includes a State column. */
  showState: boolean;
}

export function DueCell({ card, showState }: DueCellProps) {
  const label = gridValue(card, "due");
  if (showState && label === card.state) return <span className="text-muted-foreground">—</span>;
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
