import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useRef } from "react";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { Dialog, DialogContent } from "@orbit/ui/components/ui/dialog";
import type { LayoutNote } from "./layout-note";
import type { NoteTemplate } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { loadLayout } from "./load-layout";
import { LayoutForm } from "./layout-form";

interface TemplateEditorProps {
  /** Note associated with the current card or edit. */
  note: LayoutNote;
  /** Values in display order. */
  values: string[];
  /** Tags attached to the notes. */
  tags: string;
  /** Beginning of the selected range. */
  start: number;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: (templates: NoteTemplate[]) => void;
}

export function TemplateEditor({ note, values, tags, start, close, saved }: TemplateEditorProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const { source, data: fields } = useAsyncRead(loadLayout, note.modelId, 0);
  const frame = (message: ReactNode) => (
    <div className="p-4">
      <ScreenTitle as="h2" id="layout-title">
        Card template editor
      </ScreenTitle>
      {message}
      <Button onClick={close}>Close</Button>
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

        if (fields) surface.querySelector<HTMLButtonElement>("[data-layout-cancel]")?.click();
        else close();
      }}
    >
      <DialogContent
        ref={contentRef}
        showCloseButton={false}
        className="layout-dialog w-[min(1280px,calc(100vw-24px))] max-w-none sm:max-w-none p-0 gap-0"
        aria-labelledby="layout-title"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Read
          source={source}
          fallback={frame(<SkeletonRows aria-label="Loading templates" rows={3} />)}
          failure={(error) =>
            frame(
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>,
            )
          }
        >
          {(fields) => (
            <LayoutForm
              {...fields}
              note={note}
              values={values}
              tags={tags}
              start={start}
              close={close}
              saved={saved}
            />
          )}
        </Read>{" "}
      </DialogContent>
    </Dialog>
  );
}
