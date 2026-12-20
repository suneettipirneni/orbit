import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
import { useReducer } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import type { CatalogType, LatexSettings } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import { FieldError, FieldGroup } from "@orbit/ui/components/ui/field";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import { SelectField } from "@orbit/ui/components/select-field";
import { Textarea } from "@orbit/ui/components/ui/textarea";
import { request } from "../../lib/api";

const load = (modelId: number, signal?: AbortSignal) =>
  request("latexSettings", { modelId }, signal);
type Values = Pick<LatexSettings, "header" | "footer" | "svg">;
interface Draft extends Partial<Values> {
  /** Failure to report for the current operation. */
  error?: string;
}

interface LatexSettingsDialogProps {
  /** Discriminator used to interpret this latex settings dialog. */
  type: CatalogType;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function LatexSettingsDialog({ type, close, saved }: LatexSettingsDialogProps) {
  const { source: read, data: source, error } = useAsyncRead(load, type.id, undefined);
  const { pending: busy, run: execute } = useButtonAction();
  const [draft, patch] = useReducer(
    (state: Draft, update: Partial<Draft>) => ({ ...state, ...update }),
    {},
  );
  const header = draft.header ?? source?.header ?? "",
    footer = draft.footer ?? source?.footer ?? "",
    svg = draft.svg ?? source?.svg ?? false;
  const dirty =
    source && (source.header !== header || source.footer !== footer || source.svg !== svg);
  useExitGuard("LaTeX settings", !!dirty, busy);
  async function save() {
    if (!source || !dirty) return;
    return execute(async (signal) => {
      patch({ error: undefined });
      try {
        await request("saveLatexSettings", { ...source, header, footer, svg }, signal);
        saved();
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
      <DialogContent className="max-h-[calc(100dvh-2rem)] sm:max-w-lg" showCloseButton={!busy}>
        <DialogHeader className="pr-6">
          <DialogTitle>LaTeX settings</DialogTitle>
          <DialogDescription className="break-words">
            Classic formula images in {type.name}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Read
            source={read}
            fallback={<SkeletonRows aria-label="Loading LaTeX settings" rows={3} />}
            failure={() => null}
          >
            {() => (
              <FieldGroup className="min-h-0 w-auto gap-3 overflow-y-auto p-1 -m-1">
                <LabeledField label="Image format" orientation="horizontal">
                  {(id) => (
                    <SelectField
                      id={id}
                      value={svg ? "svg" : "png"}
                      items={[
                        { value: "png", label: "PNG" },
                        { value: "svg", label: "SVG" },
                      ]}
                      onValueChange={(v) => patch({ svg: v === "svg" })}
                      disabled={busy}
                    />
                  )}
                </LabeledField>
                {(["header", "footer"] as const).map((key) => (
                  <LabeledField
                    key={key}
                    label={key === "header" ? "Document header" : "Document footer"}
                  >
                    {(id) => (
                      <Textarea
                        id={id}
                        className="field-sizing-fixed max-h-[38dvh] resize-y font-mono text-control"
                        rows={key === "header" ? 10 : 2}
                        spellCheck={false}
                        autoCapitalize="off"
                        value={key === "header" ? header : footer}
                        onChange={(e) => patch({ [key]: e.target.value })}
                        disabled={busy}
                      />
                    )}
                  </LabeledField>
                ))}
              </FieldGroup>
            )}
          </Read>
          {(draft.error || error) && <FieldError>{draft.error || error}</FieldError>}
          <DialogFooter className="flex-row justify-end">
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={!dirty}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
