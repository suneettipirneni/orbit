import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@orbit/ui/components/ui/dialog";
import { useRef, useState } from "react";
import { Button } from "@orbit/ui/button";
import { X } from "lucide-react";
import { request } from "../../lib/api";
import { FieldForm } from "./field-form";
const list = (_: unknown, signal?: AbortSignal) => request("fieldTypes", {}, signal);
const read = (id: number, signal?: AbortSignal) =>
  request("fieldDefinition", { modelId: id }, signal);
interface FieldsProps {
  /** Identifier for this fields. */
  id: number;
  /** Note types available in the collection. */
  models: { id: number; name: string }[];
  /** Reports the chosen item to the owner. */
  choose: (id: number) => void;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function Fields({ id, models, choose, close, saved }: FieldsProps) {
  const { source } = useAsyncRead(read, id, 0);
  return (
    <Read key={id} source={source} fallback={<SkeletonRows aria-label="Loading fields" rows={5} />}>
      {(fields) => (
        <FieldForm def={fields} models={models} choose={choose} close={close} saved={saved} />
      )}
    </Read>
  );
}
interface FieldManagerProps {
  /** Model ID supplied when the view opens. */
  initialModelId?: number;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function FieldManager({ initialModelId, profile, close, saved }: FieldManagerProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const { source } = useAsyncRead(list, profile, 0);
  const [selection, choose] = useState<number | undefined>(initialModelId);

  function dismiss(el: HTMLElement) {
    const cancel = el.querySelector<HTMLButtonElement>("[data-field-dismiss]");
    if (cancel) cancel.click();
    else close();
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (open) return;
        const surface = contentRef.current;
        if (!surface) return;

        dismiss(surface);
      }}
    >
      <DialogContent
        ref={contentRef}
        showCloseButton={false}
        className="field-manager w-[min(505px,calc(100vw-16px))] max-w-none sm:max-w-none p-0 gap-0"
        aria-labelledby="manage-fields-title"
      >
        <DialogHeader className="fields-heading flex-row items-center justify-between">
          <DialogTitle id="manage-fields-title">Manage fields for note type</DialogTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close field manager"
            onClick={(e) =>
              dismiss(e.currentTarget.closest<HTMLElement>("[data-slot=dialog-content]")!)
            }
          >
            <X />
          </Button>
        </DialogHeader>
        <Read source={source} fallback={<SkeletonRows aria-label="Loading note types" rows={5} />}>
          {(fields) => {
            const id = selection ?? fields.selected ?? fields.models[0]?.id;
            return id ? (
              <Fields
                key={id}
                id={id}
                models={fields.models}
                choose={choose}
                close={close}
                saved={saved}
              />
            ) : (
              <p>No note types available.</p>
            );
          }}
        </Read>
      </DialogContent>
    </Dialog>
  );
}
