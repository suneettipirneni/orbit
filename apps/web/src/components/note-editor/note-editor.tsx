import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useRef } from "react";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { Dialog, DialogContent } from "@orbit/ui/components/ui/dialog";
import type { NoteEditorTarget } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { NewNote } from "./new-note";
import { NoteForm } from "./note-form";
import { useAsyncRead } from "@orbit/react-hooks";
import { loadEditableNote, useEditableNote } from "./use-editable-note";

interface Props {
  /** Model ID supplied when the view opens. */
  initialModelId?: number;
  /** Destination of the current operation. */
  target?: NoteEditorTarget;
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}
export function NoteEditor(props: Props) {
  const { target, close } = props;
  const { source } = useAsyncRead(loadEditableNote, target);

  const contentRef = useRef<HTMLDivElement>(null);
  const frame = (message: React.ReactNode) => (
    <div className="p-4">
      <ScreenTitle as="h2" id="edit-note-title">
        {target === undefined ? "Add note" : "copy" in target ? "Create copy" : "Edit note"}
      </ScreenTitle>
      {message}
      <Button variant="outline" onClick={close}>
        Close
      </Button>
    </div>
  );
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (open) return;
        const surface = contentRef.current;
        if (!surface) return;

        const dismiss = surface.querySelector<HTMLButtonElement>("button[data-dismiss]");
        if (dismiss) dismiss.click();
        else close();
      }}
    >
      <DialogContent
        ref={contentRef}
        showCloseButton={false}
        className="note-editor w-[min(var(--editor-width,860px),calc(100vw-24px))] max-w-none sm:max-w-none p-0 gap-0"
        aria-labelledby="edit-note-title"
      >
        <Read
          source={source}
          fallback={frame(<SkeletonRows aria-label="Loading note" rows={3} />)}
          failure={(error) =>
            frame(
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>,
            )
          }
        >
          {(initial) => <Content {...props} initial={initial} />}
        </Read>
      </DialogContent>
    </Dialog>
  );
}

interface ContentProps extends Props {
  /** Starting value before any local edits. */
  initial: Awaited<ReturnType<typeof loadEditableNote>>;
}

export function Content({ initialModelId, initial, deckId, close, saved }: ContentProps) {
  const { note, options, error, templatesSaved } = useEditableNote(initial);
  return (
    <>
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
      ) : null}
    </>
  );
}
