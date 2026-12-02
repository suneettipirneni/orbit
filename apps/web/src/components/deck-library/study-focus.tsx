import type { DeckRow } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { Play, CheckCheck } from "lucide-react";
import { DeckMark } from "./deck-mark";

export function StudyFocus({ deck, study }: { deck?: DeckRow; study: () => void }) {
  return (
    <section className="grid gap-4" aria-label="Next study session">
      <div className="grid gap-1">
        <h2 className="text-section">Today</h2>
        <p className="text-caption text-muted-foreground">Your next study session</p>
      </div>
      {deck ? (
        <>
          <div className="flex items-center gap-2.5">
            <DeckMark name={deck.name} />
            <div className="grid min-w-0 gap-0.5">
              <strong className="truncate text-object">{deck.name}</strong>
              <span className="text-caption text-muted-foreground">
                {deck.new + deck.learning + deck.review} cards available
              </span>
            </div>
          </div>
          <Button onClick={study} className="w-full" title={"Study " + deck.name}>
            <Play data-icon="inline-start" />
            Study {deck.name}
          </Button>
        </>
      ) : (
        <div className="flex items-center gap-2 text-control text-muted-foreground">
          <CheckCheck className="size-4" />
          You’re caught up for today.
        </div>
      )}
    </section>
  );
}
