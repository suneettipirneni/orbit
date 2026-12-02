import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useRef } from "react";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { Dialog, DialogContent } from "@orbit/ui/components/ui/dialog";
import type { LayoutNote } from "./layout-note";
import type { NoteTemplate } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { loadLayout } from "./load-layout";
import { useBrowserDetails } from "../card-browser/use-note-fields";
import { LayoutForm } from "./layout-form";

export function TemplateEditor({
  note,
  values,
  tags,
  start,
  close,
  saved,
}: {
  note: LayoutNote;
  values: string[];
  tags: string;
  start: number;
  close: () => void;
  saved: (templates: NoteTemplate[]) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const { fields, error } = useBrowserDetails(loadLayout, note.modelId, 0);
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
        {fields ? (
          <LayoutForm
            {...fields}
            note={note}
            values={values}
            tags={tags}
            start={start}
            close={close}
            saved={saved}
          />
        ) : (
          <div className="p-4">
            <ScreenTitle as="h2" id="layout-title">
              Card template editor
            </ScreenTitle>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : (
              <p role="status">Loading templates…</p>
            )}
            <Button onClick={close}>Close</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
