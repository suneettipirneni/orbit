import type { CardInfo } from "@orbit/contracts";
import { CardOverview } from "./card-overview";
import { ReviewActivity } from "./review-activity";
import { NoteDetails } from "./note-details";

export function CardInfoDetails({
  card,
  asOf,
  detached,
}: {
  card: CardInfo;
  asOf: number;
  detached?: boolean;
}) {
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
