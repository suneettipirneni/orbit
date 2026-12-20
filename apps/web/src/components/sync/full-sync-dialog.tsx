import { useButtonAction } from "@orbit/react-hooks";
import { useRef, useState } from "react";
import type { WorkspacePrompt, FullSyncDirection } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldTitle,
} from "@orbit/ui/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@orbit/ui/components/ui/radio-group";
import { request } from "../../lib/api";

const copy = {
  upload: {
    label: "Keep this device’s copy",
    action: "Replace server copy",
    summary: "Upload and replace the server collection.",
    detail:
      "Replace the server collection with the notes, cards, and review history on this device.",
  },
  download: {
    label: "Keep the server’s copy",
    action: "Replace device copy",
    summary: "Back up and replace this device’s collection.",
    detail: "Back up this device’s collection, then replace it with the server copy.",
  },
};

interface FullSyncDialogProps {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Text to present to the user. */
  message: string;
  /** Details of the pending whole-collection transfer. */
  fullSync: NonNullable<WorkspacePrompt["fullSync"]>;
}

export function FullSyncDialog({ ticket, message, fullSync }: FullSyncDialogProps) {
  const { directions } = fullSync;
  const single = directions.length === 1 ? directions[0] : undefined;
  const [direction, setDirection] = useState<FullSyncDirection | undefined>(single);
  const { pending: busy, run: execute } = useButtonAction();
  const [error, setError] = useState("");
  const cancelButton = useRef<HTMLButtonElement>(null);
  function answer(choice?: FullSyncDirection) {
    return execute(async (signal) => {
      try {
        await request(
          "answerWorkspacePrompt",
          { ticket, accepted: !!choice, direction: choice },
          signal,
        );
      } catch (reason) {
        setError((reason as Error).message);
      }
    });
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) void answer();
      }}
    >
      <DialogContent
        initialFocus={cancelButton}
        showCloseButton={false}
        className="flex w-[min(420px,calc(100%-30px))] flex-col overflow-hidden p-0"
      >
        <DialogHeader className="shrink-0 px-4 pt-4 pb-3">
          <DialogTitle>
            {single === "upload"
              ? "Upload this collection?"
              : single === "download"
                ? "Download the server collection?"
                : "Choose a collection to keep"}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">{message}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-2 overflow-y-auto px-4 pb-4">
          {single ? (
            <p className="text-control">{copy[single].detail}</p>
          ) : (
            <RadioGroup
              aria-label="Collection to keep"
              value={direction ?? null}
              disabled={busy}
              onValueChange={(value) => {
                if (value === "upload" || value === "download") setDirection(value);
              }}
            >
              {directions.map((value) => (
                <FieldLabel key={value} htmlFor={"full-sync-" + value}>
                  <Field orientation="horizontal">
                    <RadioGroupItem
                      id={"full-sync-" + value}
                      value={value}
                      aria-labelledby={"full-sync-label-" + value}
                      aria-describedby={"full-sync-detail-" + value}
                    />
                    <FieldContent>
                      <FieldTitle id={"full-sync-label-" + value}>{copy[value].label}</FieldTitle>
                      <FieldDescription id={"full-sync-detail-" + value}>
                        {copy[value].summary}
                      </FieldDescription>
                    </FieldContent>
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
          )}
          {error && <FieldError role="alert">{error}</FieldError>}
        </div>
        <DialogFooter className="m-0 shrink-0 flex-row justify-end py-2.5">
          <DialogClose render={<Button ref={cancelButton} variant="secondary" disabled={busy} />}>
            Cancel
          </DialogClose>
          <Button disabled={busy || !direction} action={() => answer(direction)}>
            {direction ? copy[direction].action : "Continue"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
