import { CalendarDays, CircleDot, Flag, Layers2, Tags } from "lucide-react";
import { DeckMark } from "../deck-library/deck-mark";
import { DeckPath } from "../deck-library/deck-path";
import { Badge } from "@orbit/ui/components/ui/badge";
import type { BrowserCard } from "@orbit/contracts";
import { CardFlag, flagName } from "./card-flag";
import { TagList } from "./note-fields";

interface Props {
  /** Card being displayed or edited. */
  card: BrowserCard;
  /** Tags included in this inspector properties. */
  tags: string[];
  /** Display names for card flags. */
  flagLabels: Record<string, string>;
}

export function InspectorProperties({ card, tags, flagLabels }: Props) {
  return (
    <section className="mt-4" aria-label="Card details">
      <dl className="grid gap-2 text-control [&>div]:grid [&>div]:grid-cols-[5.5rem_minmax(0,1fr)] [&>div]:items-baseline [&>div]:gap-3 [&_dt]:flex [&_dt]:items-center [&_dt]:gap-2 [&_dt]:text-muted-foreground [&_dt_svg]:size-3.5 [&_dd]:min-w-0 [&_dd]:wrap-anywhere">
        <div>
          <dt>
            <Layers2 aria-hidden="true" />
            Deck
          </dt>
          <dd>
            <span className="deck-label flex items-center gap-1.5">
              <DeckMark name={card.deck} />
              <DeckPath name={card.deck} />
            </span>
          </dd>
        </div>
        <div>
          <dt>
            <CircleDot aria-hidden="true" />
            State
          </dt>
          <dd>
            <Badge className="grid-state" data-state={card.state} variant="secondary">
              {card.state}
            </Badge>
          </dd>
        </div>
        {(card.dueDate !== null || card.duePosition !== null) && (
          <div>
            <dt>
              <CalendarDays aria-hidden="true" />
              {card.dueDate !== null ? "Due" : "Position"}
            </dt>
            <dd>
              {card.dueDate !== null
                ? new Date(card.dueDate * 1000).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : card.duePosition}
            </dd>
          </div>
        )}
        {tags.length > 0 && (
          <div className={tags.length > 1 ? "many-tags" : undefined}>
            <dt>
              <Tags aria-hidden="true" />
              Tags
            </dt>
            <dd>
              <TagList tags={tags} />
            </dd>
          </div>
        )}
        {card.flag > 0 && (
          <div>
            <dt>
              <Flag aria-hidden="true" />
              Flag
            </dt>
            <dd className="inline-flex items-center gap-1">
              <CardFlag index={card.flag} />
              {flagName(card.flag, flagLabels)}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
