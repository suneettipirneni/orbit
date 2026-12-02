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
export function CreateType({
  types,
  initial,
  close,
  saved,
}: {
  types: CatalogType[];
  initial?: number;
  close: () => void;
  saved: (id: number) => void;
}) {
  const [s, patch] = useReducer(
    (s: { source: string; name?: string; busy: boolean; error: string }, p: Partial<typeof s>) => ({
      ...s,
      ...p,
    }),
    { source: initial ? String(initial) : "KIND_BASIC", busy: false, error: "" },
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
    if (s.busy || !name.trim()) return;
    patch({ busy: true, error: "" });
    try {
      const { id } = builtIn
        ? await request("createStockType", { kind: builtIn, name })
        : await request("cloneType", { modelId: Number(s.source), name });
      saved(id);
    } catch (e) {
      patch({ busy: false, error: (e as Error).message });
    }
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !s.busy) close();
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
            disabled={s.busy}
            change={(source) => patch({ source, error: "" })}
          />
          <LabeledField label="Name">
            {(id) => (
              <Input
                id={id}
                autoFocus
                required
                disabled={s.busy}
                value={name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            )}
          </LabeledField>

          {s.error && <FieldError>{s.error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={s.busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={s.busy || !name.trim()}>
              Create note type
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
