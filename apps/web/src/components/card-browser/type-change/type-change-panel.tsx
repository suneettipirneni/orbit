import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../../lib/async-content";
import type { ReadResult } from "@orbit/react-hooks";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { X } from "lucide-react";
import type { TypeChangeScope, TypeConversion } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { ConversionImpact } from "./conversion-impact";
import { TypeDestination } from "./type-destination";
import { request } from "../../../lib/api";
import { count, type CardBatch } from "../use-card-batch";
import type { BrowserMode } from "../use-card-search";
import { MappingForm } from "./mapping-form";

const forCards = (ids: Set<number>, signal?: AbortSignal) =>
  request("noteTypeChangeScope", { mode: "cards", ids: [...ids] }, signal);
const forNotes = (ids: Set<number>, signal?: AbortSignal) =>
  request("noteTypeChangeScope", { mode: "notes", ids: [...ids] }, signal);
const trigger = () =>
  document.getElementById("batch-more-actions") ?? document.getElementById("card-search");

interface TypeChangePanelProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Determines how to interpret the current input. */
  mode: BrowserMode;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
}

export function TypeChangePanel({ batch, mode, wide }: TypeChangePanelProps) {
  const {
    source,
    data: scope,
    error,
  } = useAsyncRead(mode === "cards" ? forCards : forNotes, batch.ids, 0);
  return (
    <MappingPanel
      key={scope?.ticket}
      source={source}
      scope={scope}
      error={error}
      batch={batch}
      wide={wide}
    />
  );
}

interface MappingPanelProps {
  /** Read started by the owner for this view. */
  source: Promise<ReadResult<TypeChangeScope>>;
  /** Restricts which records the operation can affect. */
  scope?: TypeChangeScope;
  /** Failure to report for the current operation. */
  error?: string;
  /** Group of records to process together. */
  batch: CardBatch;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
}

const loadMapping = (
  [id, scope]: readonly [number, MappingPanelProps["scope"]],
  signal?: AbortSignal,
) =>
  id && scope
    ? request("noteTypeMapping", { ticket: scope.ticket, targetId: id }, signal)
    : Promise.resolve(undefined);
export function MappingPanel({ source, scope, error, batch, wide }: MappingPanelProps) {
  const [target, setTarget] = useState(0);
  const {
    source: mappingSource,
    data: mapping,
    error: mappingError,
  } = useAsyncRead(loadMapping, [target, scope] as const, 0);
  const [draft, setDraft] = useState<TypeConversion>();
  const values =
    mapping &&
    (draft?.ticket === mapping.ticket
      ? draft
      : {
          ticket: mapping.ticket,
          fields: mapping.fieldsMap,
          cards: mapping.cardsMap,
        });
  const changed =
    values &&
    (scope?.sourceId !== target ||
      values.fields.some((v, i) => v !== i) ||
      values.cards.some((v, i) => v !== i));
  function close() {
    if (batch.saving) return;
    batch.dispatch({ type: "close" });
    if (wide) trigger()?.focus();
  }
  return (
    <DetailDrawer
      inline={wide}
      open
      title="Change note type"
      description={
        scope
          ? "From " +
            scope.sourceName +
            " · " +
            count(scope.notes, "note") +
            " · " +
            count(scope.cards, "card")
          : "Browser selection"
      }
      closeIcon={<X />}
      returnFocus={trigger}
      onOpenChange={(v) => {
        if (!v) close();
      }}
      actions={
        <>
          {mapping && values && <ConversionImpact mapping={mapping} values={values} />}
          <Button variant="outline" disabled={batch.saving} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="convert-note-type" disabled={!changed || batch.saving}>
            {batch.saving ? "Changing…" : "Change type"}
          </Button>
        </>
      }
    >
      <Read
        source={source}
        fallback={<SkeletonRows aria-label="Checking selected notes" rows={2} />}
        failure={() => null}
      >
        {(scope) => (
          <div className="type-conversion">
            <TypeDestination
              types={scope.types}
              value={target}
              disabled={batch.saving}
              change={setTarget}
            />
            {scope.siblings > 0 && (
              <p className="sibling-count">
                Includes {count(scope.siblings, "sibling card")} outside the selection.
              </p>
            )}
            {target > 0 && (
              <Read
                key={target}
                source={mappingSource}
                fallback={<SkeletonRows aria-label="Loading mapping" rows={3} />}
                failure={() => null}
              >
                {(mapping) =>
                  mapping &&
                  values && (
                    <MappingForm
                      key={mapping.ticket}
                      scope={scope}
                      mapping={mapping}
                      batch={batch}
                      target={target}
                      values={values}
                      change={setDraft}
                      enabled={!!changed && !batch.saving}
                    />
                  )
                }
              </Read>
            )}
          </div>
        )}
      </Read>
      {(error || mappingError || batch.error) && (
        <Alert variant="destructive">
          <AlertDescription>{error || mappingError || batch.error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
