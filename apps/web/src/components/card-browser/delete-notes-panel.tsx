import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { X } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { request } from "../../lib/api";
import { count, type CardBatch } from "./use-card-batch";
import type { BrowserMode } from "./use-card-search";

const previewCards = (ids: Set<number>) =>
  request("previewDeleteNotes", { ids: [...ids], mode: "cards" });
const previewNotes = (ids: Set<number>) =>
  request("previewDeleteNotes", { ids: [...ids], mode: "notes" });
const trigger = () =>
  document.getElementById("batch-more-actions") ?? document.getElementById("card-search");

interface DeleteNotesPanelProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Version used to detect changes to the delete notes panel. */
  revision: number;
}

export function DeleteNotesPanel({ batch, mode, wide, revision }: DeleteNotesPanelProps) {
  const {
    source: read,
    data: preview,
    error,
  } = useAsyncRead(mode === "cards" ? previewCards : previewNotes, batch.ids, revision);
  function close() {
    if (batch.saving) return;
    batch.dispatch({ type: "close" });
    if (wide) trigger()?.focus();
  }
  return (
    <DetailDrawer
      open
      inline={wide}
      title="Delete notes"
      description={count(batch.ids.size, mode === "cards" ? "selected card" : "selected note")}
      closeIcon={<X />}
      returnFocus={trigger}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      actions={
        <>
          <Button variant="outline" disabled={batch.saving} onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={!preview || batch.saving}
            action={() => preview && batch.deleteNotes(preview)}
          >
            {batch.saving
              ? "Deleting…"
              : preview
                ? "Delete " + count(preview.notes, "note")
                : "Delete notes"}
          </Button>
        </>
      }
    >
      <Read
        source={read}
        fallback={<SkeletonRows aria-label="Checking selected notes" rows={2} />}
        failure={() => null}
      >
        {(preview) => (
          <>
            <div className="delete-scope">
              <p>
                Deleting {count(preview.notes, "note")} will remove {count(preview.cards, "card")}{" "}
                from your collection.
              </p>
              {preview.siblings > 0 && (
                <p className="mt-1 text-muted-foreground">
                  Includes {count(preview.siblings, "sibling card")} outside your selection.
                </p>
              )}
            </div>
            <h3>Notes to delete</h3>
            <ul className="delete-note-list">
              {preview.sample.map((note) => (
                <li key={note.id}>
                  <div>
                    <strong dir="auto">{note.title}</strong>
                    <small>{note.type}</small>
                  </div>
                  <small>{count(note.cards, "card")}</small>
                </li>
              ))}
            </ul>
            {preview.notes > preview.sample.length && (
              <p className="mt-2 text-muted-foreground">
                Showing {preview.sample.length} of {count(preview.notes, "note")}.
              </p>
            )}
          </>
        )}
      </Read>
      {(error || batch.error) && (
        <Alert variant="destructive">
          <AlertDescription>{error || batch.error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
