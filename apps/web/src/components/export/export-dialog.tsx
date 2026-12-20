import { useButtonAction } from "@orbit/react-hooks";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { useReducer } from "react";
import { Check, Download } from "lucide-react";
import type {
  DeckRow,
  ExportFormat,
  ExportOption,
  ExportSelection,
  ExportResult,
} from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { ExportFields } from "./export-fields";
import { formatOptions } from "./export-options";

interface State {
  /** Format used to encode or present this data. */
  format: ExportFormat;
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Content to include in the export. */
  include: ExportOption[];
  /** Failure to report for the current operation. */
  error?: string;
  /** Result returned for the current export dialog. */
  result?: Extract<ExportResult, { saved: true }>;
}
interface ExportDialogProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Decks included in this export dialog. */
  decks: DeckRow[];
  /** Current selection in the export dialog. */
  selected?: number;
  /** Items included in the current selection. */
  selection?: ExportSelection;
  /** Dismisses the current surface. */
  close: () => void;
}

export function ExportDialog({ profile, decks, selected, selection, close }: ExportDialogProps) {
  const { pending, run: execute } = useButtonAction();
  const [s, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    {
      format: "apkg",
      deckId: selected,
      include: ["media", "presets", "html", "tags", "deck", "notetype", "guid"],
    },
  );
  async function save() {
    return execute(async (signal) => {
      patch({ error: undefined });
      try {
        const result = await request(
          "exportFile",
          {
            profile,
            format: s.format,
            selection,
            deckId: selection || s.format === "colpkg" ? undefined : s.deckId,
            include: s.include.filter((key) => formatOptions[s.format].includes(key)),
          },
          signal,
        );
        patch({ result: result.saved ? result : undefined });
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <DialogContent
        className="export-dialog flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-2xl"
        aria-labelledby="export-title"
      >
        <DialogHeader>
          <DialogTitle id="export-title">
            {s.result ? "Export complete" : selection ? "Export selection" : "Export"}
          </DialogTitle>
          <DialogDescription>
            {s.result
              ? "Your file is ready."
              : "Choose a format, select your content, and save a copy."}
          </DialogDescription>
        </DialogHeader>
        {s.result ? (
          <p className="export-result" role="status">
            <Check />
            <span>
              Saved <strong>{s.result.name}</strong>
              {s.result.count !== null && (
                <small>
                  {s.result.count.toLocaleString()}{" "}
                  {s.format === "cards" || s.format === "ankipatch"
                    ? s.result.count === 1
                      ? "card"
                      : "cards"
                    : s.result.count === 1
                      ? "note"
                      : "notes"}
                </small>
              )}
            </span>
          </p>
        ) : (
          <FieldSet className="export-body @container" disabled={pending}>
            <ExportFields
              pending={pending}
              {...s}
              decks={decks}
              selection={selection}
              selectFormat={(format) => patch({ format })}
              selectDeck={(deckId) => patch({ deckId })}
              toggle={(key) =>
                patch({
                  include: s.include.includes(key)
                    ? s.include.filter((k) => k !== key)
                    : [...s.include, key],
                })
              }
            />
            {s.error && <FieldError>{s.error}</FieldError>}
          </FieldSet>
        )}
        <DialogFooter>
          {s.result ? (
            <Button onClick={close}>Done</Button>
          ) : (
            <>
              <Button variant="outline" disabled={pending} onClick={close}>
                Cancel
              </Button>
              <Button disabled={pending} action={save}>
                <Download />
                {pending ? "Exporting…" : "Save as…"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
