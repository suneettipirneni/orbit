import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { lazy, Suspense, useReducer } from "react";
import type { BrowserTemplateSettings, NoteTemplate } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import { FieldError } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { FontFamilyField } from "../field-manager/font-family-field";

const SourceCode = lazy(() => import("../source-code/source-code"));
const defaults: BrowserTemplateSettings = { front: "", back: "", font: "", size: 0 };

interface BrowserAppearanceDialogProps {
  /** Card template used for rendering. */
  template: NoteTemplate;
  /** Note fields in schema order. */
  fields: string[];
  /** Dismisses the current surface. */
  close: () => void;
  /** Commits the current choices. */
  apply: (value: BrowserTemplateSettings) => void;
}

export function BrowserAppearanceDialog({
  template,
  fields,
  close,
  apply,
}: BrowserAppearanceDialogProps) {
  const initial = template.browser ?? defaults;
  const [draft, patch] = useReducer(
    (s: BrowserTemplateSettings, p: Partial<BrowserTemplateSettings>) => ({ ...s, ...p }),
    initial,
  );
  const same = (b: BrowserTemplateSettings) =>
    draft.front === b.front &&
    draft.back === b.back &&
    draft.font === b.font &&
    draft.size === b.size;
  const invalidSize =
    draft.size !== 0 &&
    draft.size !== initial.size &&
    (!Number.isInteger(draft.size) || draft.size < 6 || draft.size > 99);
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>Browser appearance</DialogTitle>
          <DialogDescription>{template.name} · Empty settings use the defaults.</DialogDescription>
        </DialogHeader>
        <Suspense fallback={<SkeletonRows aria-label="Opening template fields" rows={5} />}>
          {(["front", "back"] as const).map((side) => {
            const label = side === "front" ? "Browser question" : "Browser answer";
            return (
              <LabeledField key={side} label={label} className="gap-1">
                {(id) => (
                  <SourceCode
                    id={id}
                    kind="template"
                    fields={fields}
                    label={label}
                    value={draft[side]}
                    change={(v) => patch({ [side]: v })}
                  />
                )}
              </LabeledField>
            );
          })}
        </Suspense>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
          <FontFamilyField value={draft.font} disabled={false} change={(font) => patch({ font })} />
          <LabeledField label="Size (px)" className="gap-1">
            {(id) => (
              <Input
                id={id}
                type="number"
                min="6"
                max="99"
                aria-invalid={invalidSize}
                step="1"
                placeholder="Default"
                value={draft.size || ""}
                onChange={(e) => patch({ size: Number(e.target.value) })}
              />
            )}
          </LabeledField>
        </div>
        {invalidSize && (
          <FieldError>
            Choose a size between 6 and 99 px, or clear it to use the default.
          </FieldError>
        )}
        <DialogFooter className="flex-row flex-wrap">
          <Button
            type="button"
            variant="ghost"
            className="mr-auto"
            disabled={same(defaults)}
            onClick={() => patch(defaults)}
          >
            Reset
          </Button>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={same(initial) || invalidSize}
            onClick={() =>
              apply({
                ...draft,
                front: draft.front.trim(),
                back: draft.back.trim(),
                font: draft.font.trim(),
              })
            }
          >
            Apply to draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
