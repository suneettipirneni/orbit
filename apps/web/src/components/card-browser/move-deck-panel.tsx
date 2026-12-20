import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { X } from "lucide-react";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import type { CardBatch } from "./use-card-batch";
import { DeckDestinationList } from "./deck-destination-list";

const loadDestinations = (_: unknown, signal?: AbortSignal) =>
  request("moveDestinations", {}, signal);
const moveTrigger = () =>
  document.getElementById("open-card-move") ?? document.getElementById("card-search");
interface MoveDeckPanelProps {
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Group of records to process together. */
  batch: CardBatch;
  /** Version used to detect changes to the move deck panel. */
  revision: number;
}

export function MoveDeckPanel({ wide, batch, revision }: MoveDeckPanelProps) {
  const { source: read, data: decks, error } = useAsyncRead(loadDestinations, undefined, revision);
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
            action={() => {
              if (deck) return batch.move(deck);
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
      ) : (
        <Read
          source={read}
          fallback={<SkeletonRows aria-label="Loading decks" rows={5} />}
          failure={() => null}
        >
          {(decks) => (
            <DeckDestinationList
              decks={decks}
              selected={deckId}
              select={select}
              disabled={batch.saving}
            />
          )}
        </Read>
      )}
      {batch.error && (
        <Alert variant="destructive">
          <AlertDescription>{batch.error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
