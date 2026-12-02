import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { X } from "lucide-react";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { useBrowserDetails } from "./use-note-fields";
import type { CardBatch } from "./use-card-batch";
import { DeckDestinationList } from "./deck-destination-list";

const loadDestinations = () => request("moveDestinations", {});
const moveTrigger = () =>
  document.getElementById("open-card-move") ?? document.getElementById("card-search");
export function MoveDeckPanel({
  wide,
  batch,
  revision,
}: {
  wide: boolean;
  batch: CardBatch;
  revision: number;
}) {
  const { fields: decks, error } = useBrowserDetails(loadDestinations, undefined, revision);
  const [deckId, select] = useState<number>();
  const deck = decks?.find((d) => d.id === deckId);
  const count = batch.cardIds?.size ?? 0;
  const quantity = count.toLocaleString() + (count === 1 ? " card" : " cards");
  function cancel() {
    if (batch.saving) return;
    batch.dispatch({ type: "close" });
    moveTrigger()?.focus();
  }
  return (
    <DetailDrawer
      inline={wide}
      open
      title="Move to deck"
      description={
        deck
          ? quantity + " → " + deck.path.split("::").join(" / ")
          : "Move " + quantity + " to a deck."
      }
      closeIcon={<X />}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
      returnFocus={moveTrigger}
      actions={
        <>
          <Button variant="outline" onClick={cancel} disabled={batch.saving}>
            Cancel
          </Button>
          <Button
            disabled={!deck || !count || batch.saving || !!error}
            onClick={() => {
              if (deck) void batch.move(deck);
            }}
          >
            {batch.saving ? "Moving…" : "Move " + quantity}
          </Button>
        </>
      }
    >
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : decks ? (
        <DeckDestinationList
          decks={decks}
          selected={deckId}
          select={select}
          disabled={batch.saving}
        />
      ) : (
        <p className="muted" role="status">
          Loading decks…
        </p>
      )}
      {batch.error && (
        <Alert variant="destructive">
          <AlertDescription>{batch.error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
