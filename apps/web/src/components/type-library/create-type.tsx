import { useButtonAction } from "@orbit/react-hooks";
import { FieldError } from "@orbit/ui/components/ui/field";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogHeader,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { Input } from "@orbit/ui/components/ui/input";
import { TypeSourceField } from "./type-source-field";
import { useReducer } from "react";
import { Button } from "@orbit/ui/button";
import { stockNoteTypes, isStockNoteType, type CatalogType } from "@orbit/contracts";
import { request } from "../../lib/api";
interface CreateTypeProps {
  /** Supported note types in the current scope. */
  types: CatalogType[];
  /** Starting value before any local edits. */
  initial?: number;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: (id: number) => void;
}

export function CreateType({ types, initial, close, saved }: CreateTypeProps) {
  const { pending: busy, run: execute } = useButtonAction();
  const [s, patch] = useReducer(
    (s: { source: string; name?: string; error: string }, p: Partial<typeof s>) => ({
      ...s,
      ...p,
    }),
    { source: initial ? String(initial) : "KIND_BASIC", error: "" },
  );
  const builtIn = isStockNoteType(s.source) ? s.source : undefined;
  const baseName = builtIn ? stockNoteTypes[builtIn] : "";
  const occupied = new Set(types.map((t) => t.name.toLowerCase()));
  let suggestion: string = baseName;
  for (let suffix = 2; suggestion && occupied.has(suggestion.toLowerCase()); suffix++) {
    suggestion = baseName + " " + suffix;
  }
  const name = s.name ?? suggestion;
  async function submit() {
    if (!name.trim()) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        const { id } = builtIn
          ? await request("createStockType", { kind: builtIn, name }, signal)
          : await request("cloneType", { modelId: Number(s.source), name }, signal);
        saved(id);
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
        if (!open && !busy) close();
      }}
    >
      <DialogContent aria-labelledby="new-type-title">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle id="new-type-title">New note type</DialogTitle>
          </DialogHeader>
          <TypeSourceField
            types={types}
            value={s.source}
            disabled={busy}
            change={(source) => patch({ source, error: "" })}
          />
          <LabeledField label="Name">
            {(id) => (
              <Input
                id={id}
                autoFocus
                required
                disabled={busy}
                value={name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            )}
          </LabeledField>

          {s.error && <FieldError>{s.error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Create note type
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
