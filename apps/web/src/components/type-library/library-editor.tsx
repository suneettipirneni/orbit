import { useAsyncRead } from "@orbit/react-hooks";
import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { Dialog, DialogContent } from "@orbit/ui/components/ui/dialog";
import type { CatalogType } from "@orbit/contracts";
import { request } from "../../lib/api";
import { TemplateEditor } from "../template-editor/template-editor";
const sample = (id: number | null, signal?: AbortSignal) =>
  id ? request("editableNote", { noteId: id }, signal) : Promise.resolve(null);
interface LibraryEditorProps {
  /** Discriminator used to interpret this library editor. */
  type: CatalogType;
  /** Zero-based position in the containing list. */
  index: number;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function LibraryEditor({ type, index, close, saved }: LibraryEditorProps) {
  const { source } = useAsyncRead(sample, type.sampleId, 0);
  const frame = (message: ReactNode) => (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (open) return;
        close();
      }}
    >
      <DialogContent showCloseButton={false} aria-label="Template preview">
        {message}
        <Button variant="ghost" onClick={close}>
          Close
        </Button>
      </DialogContent>
    </Dialog>
  );
  return (
    <Read
      source={source}
      fallback={frame(
        <Skeleton role="status" aria-label="Loading sample" className="h-32 w-full" />,
      )}
      failure={(error) =>
        frame(
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>,
        )
      }
    >
      {(note) => (
        <TemplateEditor
          note={note ?? { id: 0, modelId: type.id, deck: "Note types", noteType: type.name }}
          values={note ? note.fields.map((f) => f.html) : type.fields.map(() => "")}
          tags={note?.tags.join(" ") ?? ""}
          start={Math.max(0, index)}
          close={close}
          saved={saved}
        />
      )}
    </Read>
  );
}
