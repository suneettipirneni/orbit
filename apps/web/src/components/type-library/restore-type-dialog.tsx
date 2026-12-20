import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
import { useState } from "react";
import { stockNoteTypes, type StockNoteType, isStockNoteType } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import { FieldError } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import { request } from "../../lib/api";

const load = (modelId: number, signal?: AbortSignal) =>
  request("previewRestoreType", { modelId }, signal);

interface RestoreTypeDialogProps {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Name identifying this restore type dialog. */
  name: string;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reports that restoration completed. */
  restored: (name: string, ticket?: string) => void;
}

export function RestoreTypeDialog({ modelId, name, close, restored }: RestoreTypeDialogProps) {
  const { source: read, data: preview, error: loadError } = useAsyncRead(load, modelId, undefined);
  const [chosen, setChosen] = useState<StockNoteType>();
  const { pending: busy, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  const kind = preview?.original ?? chosen;
  const stock = preview?.choices.find((c) => c.kind === kind);
  const lostFields = stock && preview?.fields.slice(stock.fields.length);
  const lostTemplates = stock && preview?.templates.slice(stock.templates.length);
  function restore() {
    if (!preview || !kind) return;
    return execute(async (signal) => {
      try {
        const { canUndo } = await request("restoreType", { ticket: preview.ticket, kind }, signal);
        restored(preview.name, canUndo ? preview.ticket : undefined);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader className="pr-6">
          <DialogTitle>Restore defaults</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {name}
            {preview && (
              <>
                {" "}
                · {preview.notes.toLocaleString()} {preview.notes === 1 ? "note" : "notes"} ·{" "}
                {preview.cards.toLocaleString()} {preview.cards === 1 ? "card" : "cards"}
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 gap-3 overflow-y-auto wrap-anywhere">
          <Read
            source={read}
            fallback={<SkeletonRows aria-label="Checking notes and cards" rows={2} />}
            failure={() => null}
          >
            {(preview) => (
              <>
                {preview.original ? (
                  <p>
                    Restore the fields, templates and styling from{" "}
                    <strong className="font-medium">{stockNoteTypes[preview.original]}</strong>.
                  </p>
                ) : (
                  <LabeledField label="Restore from">
                    {(id) => (
                      <SelectField
                        id={id}
                        value={chosen ?? ""}
                        disabled={busy}
                        onValueChange={(v) => {
                          if (isStockNoteType(v)) setChosen(v);
                        }}
                        items={[
                          { label: "Choose a built-in type", value: "", disabled: true },
                          ...preview.choices.map((c) => ({
                            label: stockNoteTypes[c.kind],
                            value: c.kind,
                          })),
                        ]}
                      />
                    )}
                  </LabeledField>
                )}
                {stock && (
                  <>
                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-y py-2">
                      <dt className="text-muted-foreground">Resulting fields</dt>
                      <dd>{stock.fields.join(" · ")}</dd>
                      <dt className="text-muted-foreground">Card templates</dt>
                      <dd>{stock.templates.join(" · ")}</dd>
                    </dl>
                    <p>
                      Field values carry over by position. Restoring replaces custom templates and
                      styling.
                    </p>
                    {!!(lostFields?.length || lostTemplates?.length) && (
                      <section className="grid gap-1" aria-label="Will be removed">
                        <h3 className="font-medium">Will be removed</h3>
                        {!!lostFields?.length && (
                          <p>
                            Values in {lostFields.join(", ")}{" "}
                            {lostFields.length === 1 ? "field" : "fields"}
                          </p>
                        )}
                        {!!lostTemplates?.length && (
                          <p>
                            Cards generated by {lostTemplates.join(", ")}{" "}
                            {lostTemplates.length === 1 ? "template" : "templates"}
                          </p>
                        )}
                      </section>
                    )}
                    {!preview.original && !lostTemplates?.length && (
                      <p>The selected type may change which cards each note generates.</p>
                    )}
                  </>
                )}
              </>
            )}
          </Read>
          {(error || loadError) && <FieldError>{error || loadError}</FieldError>}
        </div>
        <DialogFooter className="flex-row justify-end">
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            variant={lostFields?.length || lostTemplates?.length ? "destructive" : "default"}
            disabled={!stock || busy}
            action={() => restore()}
          >
            {busy ? "Restoring…" : "Restore defaults"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
