import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { Dialog, DialogContent } from "@orbit/ui/components/ui/dialog";
import type { CatalogType } from "@orbit/contracts";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { TemplateEditor } from "../template-editor/template-editor";
const sample = (id: number | null) =>
  id ? request("editableNote", { noteId: id }) : Promise.resolve(null);
export function LibraryEditor({
  type,
  index,
  close,
  saved,
}: {
  type: CatalogType;
  index: number;
  close: () => void;
  saved: () => void;
}) {
  const { fields: note, error } = useBrowserDetails(sample, type.sampleId, 0);
  if (error || note === undefined)
    return (
      <Dialog
        open
        disablePointerDismissal
        onOpenChange={(open) => {
          if (open) return;
          close();
        }}
      >
        <DialogContent showCloseButton={false} aria-label="Template preview">
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : (
            <p role="status">Loading sample…</p>
          )}
          <Button variant="ghost" onClick={close}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    );
  return (
    <TemplateEditor
      note={note ?? { id: 0, modelId: type.id, deck: "Note types", noteType: type.name }}
      values={note ? note.fields.map((f) => f.html) : type.fields.map(() => "")}
      tags={note?.tags.join(" ") ?? ""}
      start={Math.max(0, index)}
      close={close}
      saved={saved}
    />
  );
}
