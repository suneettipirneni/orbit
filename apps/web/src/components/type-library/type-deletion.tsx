import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useAsyncRead, useButtonAction } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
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

const impact = (modelId: number, signal?: AbortSignal) =>
  request("previewDeleteType", { modelId }, signal);
const count = (n: number, label: string) => n.toLocaleString() + " " + label + (n === 1 ? "" : "s");
interface TypeDeletionDialogProps {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Name identifying this type deletion dialog. */
  name: string;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reports a completed deletion to the owner. */
  deleted: (name: string, ticket?: string) => void;
}

export function TypeDeletionDialog({ modelId, name, close, deleted }: TypeDeletionDialogProps) {
  const { source, data: preview } = useAsyncRead(impact, modelId, undefined);
  const { pending: busy, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  function submit() {
    if (!preview) return;
    return execute(async (signal) => {
      try {
        const result = await request("deleteType", { ticket: preview.ticket }, signal);
        deleted(preview.name, result.canUndo ? preview.ticket : undefined);
      } catch (e) {
        setError((e as Error).message);
      }
    });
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
            <Read
              source={source}
              fallback={<SkeletonRows aria-label="Checking notes and cards" rows={2} />}
            >
              {(preview) =>
                preview.notes > 0 ? (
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
                ) : (
                  "This note type has no notes or cards."
                )
              }
            </Read>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FieldError>{error}</FieldError>}
        <AlertDialogFooter className="min-[340px]:grid min-[340px]:grid-cols-2 sm:flex">
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={!preview || busy} onClick={submit}>
            {busy ? "Deleting…" : "Delete note type"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
