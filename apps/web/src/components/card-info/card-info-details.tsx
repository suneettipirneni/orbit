import type { CardInfo } from "@orbit/contracts";
import { CardOverview } from "./card-overview";
import { ReviewActivity } from "./review-activity";
import { NoteDetails } from "./note-details";

interface CardInfoDetailsProps {
  /** Card being displayed or edited. */
  card: CardInfo;
  /** Time at which the snapshot was captured. */
  asOf: number;
  /** Whether this view runs in its own window. */
  detached?: boolean;
}

export function CardInfoDetails({ card, asOf, detached }: CardInfoDetailsProps) {
  return (
    <>
      <CardOverview card={card} revision={asOf} />
      <ReviewActivity
        cardId={String(card.id)}
        log={card.log}
        asOf={asOf}
        externalRevision={detached ? asOf : undefined}
      />
      <NoteDetails card={card} />
    </>
  );
}
