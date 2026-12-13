import { Table2 } from "lucide-react";
import { DeckCover } from "@orbit/ui/components/deck-cover";
import { Button } from "@orbit/ui/button";
import { itemColor } from "../../lib/item-color";
import type { DeckRow } from "@orbit/contracts";
import { SessionCard } from "@orbit/ui/components/session-card";

export function StudyFocus({
  deck,
  deckPath,
  study,
  browse,
}: {
  deck?: DeckRow;
  deckPath?: string;
  study: () => void;
  browse: (id: number) => void;
}) {
  return (
    <SessionCard
      name={deck?.name}
      tone={deck && itemColor(deckPath ?? deck.name)}
      count={deck ? deck.new + deck.learning + deck.review : 0}
      onStudy={study}
      onBrowse={deck && (() => browse(deck.id))}
    />
  );
}

export function CollectionFocus({
  roots,
  deckCount,
  browse,
}: {
  roots: DeckRow[];
  deckCount: number;
  browse: () => void;
}) {
  // Each root already includes all its descendants.
  const cards = roots.reduce((total, deck) => total + deck.total, 0);
  const covers = roots.filter((deck) => deck.total).slice(0, 3);
  return (
    <section className="session-card" aria-label="Collection overview">
      <div className="collection-covers" aria-hidden="true">
        {!covers.length && <DeckCover large />}
        {covers.map((deck) => (
          <DeckCover key={deck.id} tone={itemColor(deck.name)} large />
        ))}
      </div>
      <div className="session-identity">
        <p>
          {deckCount.toLocaleString()} {deckCount === 1 ? "deck" : "decks"} in collection
        </p>
        <h2>
          {cards.toLocaleString()} {cards === 1 ? "card" : "cards"}
        </h2>
      </div>
      <div className="session-actions">
        <Button className="rounded-full px-4" onClick={browse}>
          <Table2 data-icon="inline-start" /> Browse all cards
        </Button>
      </div>
    </section>
  );
}
