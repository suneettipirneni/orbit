import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import { X } from "lucide-react";
import type { TypeChangeScope, TypeConversion } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { ConversionImpact } from "./conversion-impact";
import { TypeDestination } from "./type-destination";
import { request } from "../../../lib/api";
import { useBrowserDetails } from "../use-note-fields";
import { count, type CardBatch } from "../use-card-batch";
import type { BrowserMode } from "../use-card-search";
import { MappingForm } from "./mapping-form";

const forCards = (ids: Set<number>) =>
  request("noteTypeChangeScope", { mode: "cards", ids: [...ids] });
const forNotes = (ids: Set<number>) =>
  request("noteTypeChangeScope", { mode: "notes", ids: [...ids] });
const trigger = () =>
  document.getElementById("batch-more-actions") ?? document.getElementById("card-search");

export function TypeChangePanel({
  batch,
  mode,
  wide,
}: {
  batch: CardBatch;
  mode: BrowserMode;
  wide: boolean;
}) {
  const { fields: scope, error } = useBrowserDetails(
    mode === "cards" ? forCards : forNotes,
    batch.ids,
    0,
  );
  return (
    <MappingPanel
      key={scope?.ticket ?? "loading"}
      scope={scope}
      error={error}
      batch={batch}
      wide={wide}
    />
  );
}

function MappingPanel({
  scope,
  error,
  batch,
  wide,
}: {
  scope?: TypeChangeScope;
  error?: string;
  batch: CardBatch;
  wide: boolean;
}) {
  const [target, setTarget] = useState(0);
  const load = (id: number) =>
    id && scope
      ? request("noteTypeMapping", { ticket: scope.ticket, targetId: id })
      : Promise.resolve(undefined);
  const { fields: mapping, error: mappingError } = useBrowserDetails(load, target, 0);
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
      {scope ? (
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
          {mapping && values && (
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
          )}
          {target > 0 && !mapping && !mappingError && <p role="status">Loading mapping…</p>}
        </div>
      ) : (
        !error && (
          <p role="status" className="py-3">
            Checking selected notes…
          </p>
        )
      )}
      {(error || mappingError || batch.error) && (
        <Alert variant="destructive">
          <AlertDescription>{error || mappingError || batch.error}</AlertDescription>
        </Alert>
      )}
    </DetailDrawer>
  );
}
