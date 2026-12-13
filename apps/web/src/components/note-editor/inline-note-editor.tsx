import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import type { Ref } from "react";
import type { NoteEditorTarget } from "@orbit/contracts";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Button } from "@orbit/ui/button";
import { NoteForm } from "./note-form";
import { useAsyncRead } from "@orbit/react-hooks";
import { loadEditableNote, useEditableNote } from "./use-editable-note";
import type { EditorNavigation } from "./use-editor-navigation";

type Props = {
  target: NoteEditorTarget;
  navigationRef: Ref<EditorNavigation>;
  close: () => void;
  saved: () => void;
};
export function InlineNoteEditor(props: Props) {
  const { target, close } = props;
  const { source } = useAsyncRead(loadEditableNote, target);

  return (
    <section className="browser-inline-editor" aria-label="Note editor">
      <Read
        source={source}
        fallback={<SkeletonRows aria-label="Loading note" rows={3} />}
        failure={(error) => (
          <div className="p-4">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
            <Button variant="outline" onClick={close}>
              Close
            </Button>
          </div>
        )}
      >
        {(initial) => <Content {...props} initial={initial} />}
      </Read>
    </section>
  );
}

function Content({
  initial,
  navigationRef,
  close,
  saved,
}: Props & { initial: Awaited<ReturnType<typeof loadEditableNote>> }) {
  const { note, error, templatesSaved } = useEditableNote(initial);
  return (
    <>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {note && (
        <NoteForm
          embedded
          navigationRef={navigationRef}
          templatesSaved={templatesSaved}
          note={note}
          close={close}
          saved={saved}
        />
      )}
    </>
  );
}
