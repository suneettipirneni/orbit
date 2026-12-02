import { DeckPath } from "../deck-library/deck-path";
import { Badge } from "@orbit/ui/components/ui/badge";
import type { BrowserCard } from "@orbit/contracts";
import { DeckMark } from "../deck-library/deck-mark";
import { CardFlag, flagName } from "./card-flag";
import { TagList } from "./note-fields";

interface Props {
  card: BrowserCard;
  tags: string[];
  flagLabels: Record<string, string>;
}

export function InspectorProperties({ card, tags, flagLabels }: Props) {
  return (
    <section className="mt-3 border-t border-line pt-3" aria-label="Card details">
      <dl className="grid gap-2 text-control [&>div]:grid [&>div]:grid-cols-[4rem_minmax(0,1fr)] [&>div]:items-baseline [&>div]:gap-3 [&_dt]:text-muted-foreground [&_dd]:min-w-0 [&_dd]:wrap-anywhere">
        <div>
          <dt>Deck</dt>
          <dd>
            <span className="deck-label">
              <DeckMark name={card.deck} />
              <DeckPath name={card.deck} />
            </span>
          </dd>
        </div>
        <div>
          <dt>State</dt>
          <dd>
            <Badge className="grid-state" data-state={card.state} variant="secondary">
              {card.state}
            </Badge>
          </dd>
        </div>
        {(card.dueDate !== null || card.duePosition !== null) && (
          <div>
            <dt>{card.dueDate !== null ? "Due" : "Position"}</dt>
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
            <dt>Tags</dt>
            <dd>
              <TagList tags={tags} />
            </dd>
          </div>
        )}
        {card.flag > 0 && (
          <div>
            <dt>Flag</dt>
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
