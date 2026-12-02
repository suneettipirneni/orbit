import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@orbit/ui/components/ui/alert-dialog";
import { FieldError } from "@orbit/ui/components/ui/field";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";

const impact = (modelId: number) => request("previewDeleteType", { modelId });
const count = (n: number, label: string) => n.toLocaleString() + " " + label + (n === 1 ? "" : "s");
export function TypeDeletionDialog({
  modelId,
  name,
  close,
  deleted,
}: {
  modelId: number;
  name: string;
  close: () => void;
  deleted: (name: string, ticket?: string) => void;
}) {
  const { fields: preview, error: loadError } = useBrowserDetails(impact, modelId, undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const result = await request("deleteType", { ticket: preview.ticket });
      deleted(preview.name, result.canUndo ? preview.ticket : undefined);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader className="place-items-start text-left">
          <AlertDialogTitle className="min-w-0 break-words">
            Delete {preview?.name ?? name}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {preview && preview.notes > 0 ? (
              <>
                This removes{" "}
                <strong className="whitespace-nowrap font-medium text-foreground">
                  {count(preview.notes, "note")}
                </strong>{" "}
                and{" "}
                <strong className="whitespace-nowrap font-medium text-foreground">
                  {count(preview.cards, "card")}
                </strong>{" "}
                from your collection.
              </>
            ) : preview ? (
              "This note type has no notes or cards."
            ) : (
              loadError || "Checking notes and cards…"
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FieldError>{error}</FieldError>}
        <AlertDialogFooter className="min-[340px]:grid min-[340px]:grid-cols-2 sm:flex">
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!preview || busy}
            onClick={() => void submit()}
          >
            {busy ? "Deleting…" : "Delete note type"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
