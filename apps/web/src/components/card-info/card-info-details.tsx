import type { CardInfo } from "@orbit/contracts";
import { CardOverview } from "./card-overview";
import { ReviewActivity } from "./review-activity";
import { NoteDetails } from "./note-details";

export function CardInfoDetails({ card, asOf }: { card: CardInfo; asOf: number }) {
  return (
    <>
      <CardOverview card={card} revision={asOf} />
      <ReviewActivity log={card.log} asOf={asOf} />
      <NoteDetails card={card} />
    </>
  );
}
