import { InlineCardPreview } from "../card-preview/inline-card-preview";
import { Card, CardContent, CardHeader } from "@orbit/ui/components/ui/card";
import { TagList } from "../card-browser/note-fields";
import { Button } from "@orbit/ui/button";
import { useState } from "react";
import { DeckMark } from "../deck-library/deck-mark";
import { DeckPath } from "../deck-library/deck-path";
import { Copy, Check, ChevronRight } from "lucide-react";
import type { CardInfo } from "@orbit/contracts";
import { SideMedia } from "./side-media";
import { Schedule } from "./schedule";

interface CopySideProps {
  /** Which side to display. */
  side: string;
  /** Text displayed for this entry. */
  text: string;
}

export function CopySide({ side, text }: CopySideProps) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={"Copy " + side}
      title={"Copy " + side}
      disabled={!text}
      action={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("copied");
        } catch {
          setState("error");
        }
      }}
    >
      {state === "copied" ? <Check /> : <Copy />}
      {state !== "idle" && (
        <span role="status" className={state === "copied" ? "sr-only" : ""}>
          {state === "copied" ? "Copied" : "Copy failed"}
        </span>
      )}
    </Button>
  );
}

interface CardOverviewProps {
  /** Card being displayed or edited. */
  card: CardInfo;
  /** Version used to detect changes to the card overview. */
  revision: number;
}

export function CardOverview({ card, revision }: CardOverviewProps) {
  return (
    <Card
      size="sm"
      className="gap-0 overflow-hidden rounded-control"
      role="region"
      aria-label="Card content and schedule"
    >
      <CardHeader className="card-context flex flex-wrap items-center border-b border-line pb-3">
        <span>
          <DeckMark name={card.deck} />
          <DeckPath name={card.deck} />
        </span>
        <ChevronRight />
        <span>
          {card.noteType} · {card.template}
        </span>
        {card.tags.length > 0 && <TagList tags={card.tags} />}
      </CardHeader>
      <div className="grid @min-[800px]:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
        <CardContent data-card-text className="min-w-0 px-4 py-3">
          <InlineCardPreview cardId={card.id} revision={revision} alternate="Text">
            <div data-card-question className="min-w-0 border-b border-line py-3">
              <div className="side-label">
                Question
                <CopySide side="front" text={card.question} />
              </div>
              {card.question && (
                <h2
                  className="text-object leading-relaxed whitespace-pre-line wrap-anywhere"
                  dir="auto"
                >
                  {card.question}
                </h2>
              )}
              <SideMedia media={card.questionMedia} />
            </div>
            <div className="min-w-0 py-3">
              <div className="side-label">
                Answer
                <CopySide side="back" text={card.answer} />
              </div>
              {card.answer && (
                <p
                  className="text-reading leading-relaxed whitespace-pre-line wrap-anywhere"
                  dir="auto"
                >
                  {card.answer}
                </p>
              )}
              <SideMedia media={card.answerMedia} />
            </div>
          </InlineCardPreview>
        </CardContent>
        <Schedule card={card} />
      </div>
    </Card>
  );
}
