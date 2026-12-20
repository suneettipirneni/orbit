import { Play, Table2 } from "lucide-react";
import { DeckCover } from "@orbit/ui/components/deck-cover";
import { Button } from "@orbit/ui/button";
import { DeckMark, useDeckArt } from "./deck-mark";
import { CoverButton } from "./deck-customizer";
import type { DeckRow } from "@orbit/contracts";
import { SessionCard } from "@orbit/ui/components/session-card";

interface StudyFocusProps {
  /** Deck in scope for this operation. */
  deck?: DeckRow;
  /** Full hierarchical deck name. */
  deckPath?: string;
  /** Starts a review session. */
  study: () => void;
  /** Opens the matching cards in the browser. */
  browse: (id: number) => void;
  /** Opens the customization controls. */
  customize: (id: number, trigger: HTMLElement) => void;
}

export function StudyFocus({ deck, deckPath, study, browse, customize }: StudyFocusProps) {
  const { art } = useDeckArt(deckPath ?? deck?.name ?? "");
  return (
    <SessionCard
      tone={deck ? art.tone : undefined}
      name={deck?.name}
      cover={
        deck && (
          <CoverButton
            large
            path={deckPath ?? deck.name}
            customize={(trigger) => customize(deck.id, trigger)}
          />
        )
      }
      count={deck ? deck.new + deck.learning + deck.review : 0}
      onStudy={study}
      onBrowse={deck && (() => browse(deck.id))}
    />
  );
}

interface CollectionFocusProps {
  /** Next deck offered for study and the action to start it. */
  next?: { name: string; study: () => void };
  /** Top-level decks in this collection. */
  roots: DeckRow[];
  /** Number of decks included. */
  deckCount: number;
  /** Opens the matching cards in the browser. */
  browse: () => void;
}

export function CollectionFocus({ next, roots, deckCount, browse }: CollectionFocusProps) {
  // Each root already includes all its descendants.
  const cards = roots.reduce((total, deck) => total + deck.total, 0);
  const covers = roots.filter((deck) => deck.total).slice(0, 3);
  return (
    <section className="session-card" aria-label="Collection overview">
      <div className="collection-covers" aria-hidden="true">
        {!covers.length && <DeckCover large />}
        {covers.map((deck) => (
          <DeckMark key={deck.id} name={deck.name} large />
        ))}
      </div>
      <div className="session-identity">
        <p>
          {next
            ? "Up next · " + next.name
            : `${deckCount.toLocaleString()} ${deckCount === 1 ? "deck" : "decks"} in collection`}
        </p>
        <h2>
          {cards.toLocaleString()} {cards === 1 ? "card" : "cards"}
        </h2>
      </div>
      <div className="session-actions">
        {next && (
          <Button
            className="rounded-full px-4"
            action={next.study}
            aria-label={"Start studying " + next.name}
          >
            <Play className="size-3 fill-current" data-icon="inline-start" /> Start studying
          </Button>
        )}
        <Button
          className="rounded-full px-4"
          variant={next ? "ghost" : "default"}
          onClick={browse}
          aria-label="Browse all cards"
          title="Browse all cards"
        >
          <Table2 data-icon="inline-start" /> <span>Browse all cards</span>
        </Button>
      </div>
    </section>
  );
}
