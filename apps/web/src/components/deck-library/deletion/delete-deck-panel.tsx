import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useButtonAction } from "@orbit/react-hooks";
import { Read } from "../../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import type { DeckDeletion } from "@orbit/contracts";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../../card-browser/use-note-fields";

const load = (deckId: number, signal?: AbortSignal) =>
  request("previewDeleteDeck", { deckId }, signal);

export function DeleteDeckPanel({
  deckId,
  name,
  inline,
  close,
  deleted,
}: {
  deckId: number;
  name: string;
  inline: boolean;
  close: () => void;
  deleted: (path: string, ticket?: string) => void;
}) {
  const {
    source: read,
    fields: scope,
    error: loadError,
  } = useBrowserDetails(load, deckId, undefined);
  const { pending: saving, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  const kind = scope?.filtered ? "Filtered deck" : "Regular deck";
  const action = deckId === 1 ? "Clear deck" : "Delete deck";
  function submit() {
    if (!scope) return;
    return execute(async (signal) => {
      setError("");
      try {
        const result = await request("deleteDeck", { ticket: scope.ticket }, signal);
        deleted(scope.path, result.canUndo ? scope.ticket : undefined);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }
  return (
    <DetailDrawer
      open
      inline={inline}
      title={(deckId === 1 ? "Clear " : "Delete ") + name + "?"}
      description={
        scope?.path.includes("::") ? scope.path.split("::").join(" / ") : scope ? kind : ""
      }
      closeIcon={<X />}
      returnFocus={() => document.getElementById("deck-" + deckId)}
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
      actions={
        <>
          <Button variant="outline" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!scope || saving} action={() => submit()}>
            {saving ? "Removing…" : action}
          </Button>
        </>
      }
    >
      <Read
        source={read}
        fallback={<SkeletonRows aria-label="Checking deck contents" rows={2} />}
        failure={() => null}
      >
        {(scope) => <DeletionImpact scope={scope} />}
      </Read>
      {(error || loadError) && (
        <Alert variant="destructive">
          <AlertDescription>{error || loadError}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}

function DeletionImpact({ scope }: { scope: DeckDeletion }) {
  const metrics = [
    ["Cards to delete", scope.deletedCards],
    ["Notes to delete", scope.deletedNotes],
    ["Cards returned to home decks", scope.returnedCards],
  ] as const;
  return (
    <section className="deck-deletion-impact">
      <h3>Collection changes</h3>
      <dl>
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value.toLocaleString()}</dd>
            {label === "Cards to delete" && scope.lentCards > 0 && (
              <dd className="deck-impact-note">
                Includes {scope.lentCards.toLocaleString()}{" "}
                {scope.lentCards === 1 ? "card" : "cards"} currently in other filtered decks.
              </dd>
            )}
          </div>
        ))}
      </dl>
      {scope.resetsDefault && <p>Anki recreates the empty Default deck.</p>}
      {scope.subdecks.length > 0 && (
        <>
          <h3>
            Subdecks to delete <span>{scope.subdecks.length.toLocaleString()}</span>
          </h3>
          <ul>
            {scope.subdecks.map((path) => (
              <li key={path} dir="auto">
                {path
                  .slice(scope.path.length + 2)
                  .split("::")
                  .join(" / ")}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
