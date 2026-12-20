import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import { Alert, AlertTitle, AlertDescription } from "@orbit/ui/components/ui/alert";
import { ReplaceFields, type ReplaceDraft } from "./replace-fields";
import { useReducer } from "react";
import { Layers2, X } from "lucide-react";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { Button } from "@orbit/ui/button";
import { request } from "../../../lib/api";
import type { CardBatch } from "../use-card-batch";
import type { BrowserMode } from "../use-card-search";

const trigger = () => document.getElementById("search-options-trigger");
const load = (key: string, signal?: AbortSignal) =>
  request("replaceScope", JSON.parse(key), signal);

interface ReplacePanelProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
}

export function ReplacePanel({ batch, wide, mode }: ReplacePanelProps) {
  const [draft, patch] = useReducer(
    (s: ReplaceDraft, p: Partial<ReplaceDraft>) => ({ ...s, ...p }),
    {
      entire: null,
      target: "allFields",
      search: "",
      replacement: "",
      regex: false,
      matchCase: false,
    },
  );
  const entire = draft.entire ?? !batch.ids.size;
  const key = JSON.stringify(
    entire ? { mode: "collection", ids: [] } : { mode, ids: [...batch.ids] },
  );
  const { source, data: scope, error } = useAsyncRead(load, key, 0);
  const field = draft.target.startsWith("field:") ? draft.target.slice(6) : "";
  const valid =
    scope && scope.notes > 0 && draft.search !== "" && (!field || scope.fields.includes(field));
  const count = scope
    ? scope.notes.toLocaleString() + (scope.notes === 1 ? " note" : " notes")
    : "";
  function close() {
    if (batch.saving) return;
    batch.dispatch({ type: "close" });
    if (wide) trigger()?.focus();
  }
  return (
    <DetailDrawer
      inline={wide}
      open
      title="Find and replace"
      description={entire ? "Entire collection" : "Browser selection"}
      returnFocus={trigger}
      closeIcon={<X />}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      actions={
        <>
          <Button variant="outline" disabled={batch.saving} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="replace-form" disabled={!valid || batch.saving}>
            {batch.saving ? "Replacing…" : "Replace"}
          </Button>
        </>
      }
    >
      <form
        className="replace-form"
        id="replace-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          return batch.replaceNotes({
            ticket: scope.ticket,
            target: field ? "field" : draft.target === "tags" ? "tags" : "allFields",
            field,
            search: draft.search,
            replacement: draft.replacement,
            regex: draft.regex,
            matchCase: draft.matchCase,
          });
        }}
      >
        <ReplaceFields
          draft={draft}
          patch={patch}
          fields={scope?.fields ?? []}
          mode={mode}
          hasSelection={batch.ids.size > 0}
          entire={entire}
          saving={batch.saving}
        />
        {scope && (
          <Alert role="region" className="mt-3" aria-label="Note scope">
            <Layers2 aria-hidden="true" />
            <AlertTitle>Note scope</AlertTitle>
            <AlertDescription>
              <p>
                Search {entire ? "the entire collection" : "the selection"} ·{" "}
                <strong>{count}</strong>
              </p>
              {draft.search && (
                <p className="replace-diff">
                  <code>{draft.search}</code>
                  <span aria-hidden="true">→</span>
                  <span className="sr-only">changes to</span>
                  <code>{draft.replacement || "Empty text"}</code>
                </p>
              )}
            </AlertDescription>
          </Alert>
        )}
        <Read
          source={source}
          fallback={<SkeletonRows aria-label="Reading note scope" rows={2} />}
          failure={() => null}
        >
          {() => null}
        </Read>
        {(error || batch.error) && (
          <Alert variant="destructive">
            <AlertDescription>{error || batch.error}</AlertDescription>
          </Alert>
        )}
      </form>
    </DetailDrawer>
  );
}
