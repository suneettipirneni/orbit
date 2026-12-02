import type { Ref } from "react";
import type { NoteEditorTarget } from "@orbit/contracts";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { NoteForm } from "./note-form";
import { useEditableNote } from "./use-editable-note";
import type { EditorNavigation } from "./use-editor-navigation";

export function InlineNoteEditor({
  target,
  navigationRef,
  close,
  saved,
}: {
  target: NoteEditorTarget;
  navigationRef: Ref<EditorNavigation>;
  close: () => void;
  saved: () => void;
}) {
  const { note, error, templatesSaved } = useEditableNote(target);
  return (
    <section className="browser-inline-editor" aria-label="Note editor">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {note ? (
        <NoteForm
          embedded
          navigationRef={navigationRef}
          templatesSaved={templatesSaved}
          note={note}
          close={close}
          saved={saved}
        />
      ) : (
        <div className="flex items-center justify-between gap-3 p-4">
          <p role="status">{error ? "Could not open this note." : "Loading note…"}</p>
          <Button variant="outline" onClick={close}>
            Close
          </Button>
        </div>
      )}
    </section>
  );
}
