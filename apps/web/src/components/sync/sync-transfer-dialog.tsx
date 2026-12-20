import { useButtonAction } from "@orbit/react-hooks";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useRef, useState } from "react";
import type { WorkspacePrompt } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { Progress } from "@orbit/ui/components/ui/progress";
import { Spinner } from "@orbit/ui/components/ui/spinner";
import { request } from "../../lib/api";
import { SyncChangeCounts } from "./sync-change-counts";
import { fileSize } from "../backups/format";

interface SyncTransferDialogProps extends Pick<
  WorkspacePrompt,
  "ticket" | "title" | "message" | "action"
> {
  /** Progress of the current transfer. */
  transfer: NonNullable<WorkspacePrompt["transfer"]>;
}

export function SyncTransferDialog({
  ticket,
  title,
  message,
  action,
  transfer,
}: SyncTransferDialogProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { pending, run } = useButtonAction();
  const [stopReceipt, acknowledge] = useState<string>();
  const [error, setError] = useState("");
  const bytesComplete = transfer.total > 0 && transfer.transferred >= transfer.total;
  const stopping = pending || stopReceipt === ticket || transfer.stopping;
  async function stop() {
    if (transfer.stopping || stopReceipt === ticket) return;
    return run(async (signal) => {
      setError("");
      try {
        await request("answerWorkspacePrompt", { ticket, accepted: true }, signal);
        acknowledge(ticket);
      } catch (cause) {
        setError((cause as Error).message);
      }
    });
  }
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && transfer.phase !== "media") void stop();
      }}
    >
      <DialogContent
        initialFocus={heading}
        showCloseButton={false}
        className="flex flex-col overflow-hidden p-0"
      >
        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          <DialogHeader>
            <DialogTitle ref={heading} tabIndex={-1} className="">
              {title}
            </DialogTitle>
            <DialogDescription className="wrap-anywhere">{message}</DialogDescription>
          </DialogHeader>
          {transfer.phase === "media" && transfer.counts && (
            <SyncChangeCounts counts={transfer.counts} />
          )}
          <div className="flex items-start gap-2 text-control" role="status">
            {(!transfer.total || bytesComplete || stopping) && (
              <Spinner aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            )}
            <span className="whitespace-pre-line">
              {stopping ? "Stopping sync…" : transfer.status}
            </span>
          </div>
          {transfer.phase !== "media" && transfer.counts && (
            <SyncChangeCounts counts={transfer.counts} />
          )}
          {transfer.total > 0 && (
            <div className="space-y-1.5">
              <Progress
                aria-label={title}
                value={Math.min(100, (100 * transfer.transferred) / transfer.total)}
              />
              <p className="text-control text-muted-foreground tabular-nums">
                {bytesComplete
                  ? fileSize(transfer.transferred) +
                    (transfer.phase === "upload" ? " uploaded" : " downloaded")
                  : fileSize(transfer.transferred) + " of " + fileSize(transfer.total)}
              </p>
            </div>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="m-0 shrink-0 flex-row justify-end py-2.5">
          <Button variant="secondary" disabled={stopping} action={stop}>
            {action ?? "Stop sync"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
