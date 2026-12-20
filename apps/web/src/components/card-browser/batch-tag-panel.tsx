import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { X } from "lucide-react";
import type { TagMode } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { useTagSummary } from "./use-tag-summary";
import { TagSelectionFields } from "./tag-selection-fields";
import { count, type CardBatch } from "./use-card-batch";

const trigger = () =>
  document.getElementById("open-batch-tags") ?? document.getElementById("card-search");

interface BatchTagPanelProps {
  /** Whether the browser lists cards or notes. */
  browserMode: "cards" | "notes";
  /** Group of records to process together. */
  batch: CardBatch;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Version used to detect changes to the batch tag panel. */
  revision: number;
}

export function BatchTagPanel({ browserMode, batch, wide, revision }: BatchTagPanelProps) {
  const { source: read, data: scope, error } = useTagSummary(browserMode, batch.ids, revision);
  const [mode, setMode] = useState<TagMode>(batch.tagMode ?? "add");
  const [draft, setDraft] = useState("");
  const selected = batch.ids.size;
  const selection = count(selected, browserMode === "cards" ? "selected card" : "selected note");
  function close() {
    if (batch.saving) return;
    batch.dispatch({ type: "close" });
    trigger()?.focus();
  }
  return (
    <DetailDrawer
      inline={wide}
      open
      title="Edit tags"
      description={
        scope
          ? selection +
            " · " +
            (browserMode === "cards" ? count(scope.notes, "note") : count(scope.cards, "card"))
          : selection
      }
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
            type="submit"
            form="batch-tag-form"
            disabled={!scope || !!error || !draft.trim() || batch.saving}
          >
            {batch.saving ? "Applying…" : mode === "add" ? "Add tags" : "Remove tags"}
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
          key={selected}
          source={read}
          fallback={<SkeletonRows aria-label="Loading note tags" rows={5} />}
          failure={() => null}
        >
          {(scope) => (
            <form
              id="batch-tag-form"
              className="batch-tag-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) return batch.tag(browserMode, mode, draft.trim());
              }}
            >
              {browserMode === "cards" && scope.cards > selected && (
                <Alert role="note" className="mb-3">
                  <AlertDescription>
                    {scope.cards - selected === 1
                      ? "One additional card shares"
                      : (scope.cards - selected).toLocaleString() + " additional cards share"}{" "}
                    these note tags.
                  </AlertDescription>
                </Alert>
              )}
              <TagSelectionFields
                scope={scope}
                mode={mode}
                setMode={(next) => {
                  setMode(next);
                  setDraft("");
                }}
                draft={draft}
                setDraft={setDraft}
                disabled={batch.saving}
              />
            </form>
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
