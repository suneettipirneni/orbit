import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useRef } from "react";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { Dialog, DialogContent } from "@orbit/ui/components/ui/dialog";
import type { NoteEditorTarget } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { NewNote } from "./new-note";
import { NoteForm } from "./note-form";
import { useEditableNote } from "./use-editable-note";

export function NoteEditor({
  initialModelId,
  target,
  deckId,
  close,
  saved,
}: {
  initialModelId?: number;
  target?: NoteEditorTarget;
  deckId?: number;
  close: () => void;
  saved: () => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const { note, options, error, templatesSaved } = useEditableNote(target);
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (open) return;
        const surface = contentRef.current;
        if (!surface) return;

        if (!note && !options) close();
        else surface.querySelector<HTMLButtonElement>("button[data-dismiss]")?.click();
      }}
    >
      <DialogContent
        ref={contentRef}
        showCloseButton={false}
        className="note-editor w-[min(var(--editor-width,860px),calc(100vw-24px))] max-w-none sm:max-w-none p-0 gap-0"
        aria-labelledby="edit-note-title"
      >
        {note && error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {note ? (
          <NoteForm templatesSaved={templatesSaved} note={note} close={close} saved={saved} />
        ) : options ? (
          <NewNote
            templatesSaved={templatesSaved}
            options={initialModelId ? { ...options, modelId: initialModelId } : options}
            deckId={deckId}
            close={close}
            saved={saved}
          />
        ) : (
          <div className="p-4">
            <ScreenTitle as="h2" id="edit-note-title">
              {target === undefined ? "Add note" : "copy" in target ? "Create copy" : "Edit note"}
            </ScreenTitle>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : (
              <p role="status">Loading note…</p>
            )}
            <Button variant="outline" onClick={close}>
              Close
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
