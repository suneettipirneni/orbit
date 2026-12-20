import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { useState } from "react";
import type { SyncActivity } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { MediaLogMessages } from "./media-log-messages";
import { request } from "../../lib/api";

interface MediaLogDialogProps {
  /** Activity snapshot for the current session. */
  activity?: SyncActivity;
}

export function MediaLogDialog({ activity }: MediaLogDialogProps) {
  const [error, setError] = useState("");
  async function stop(ticket: string) {
    setError("");
    try {
      await request("stopMediaSync", { ticket });
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  const ticket = activity?.mediaTicket;
  return (
    <Dialog onOpenChange={() => setError("")}>
      <DialogTrigger render={<Button variant="outline" disabled={!activity} />}>
        Media log
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="grid w-[min(440px,calc(100%-30px))] gap-3">
        <DialogHeader>
          <DialogTitle>Media sync log</DialogTitle>
          <DialogDescription role="status">
            {activity?.mediaStopping
              ? "Stopping media sync…"
              : activity?.mediaActive
                ? "Media sync in progress"
                : "Media sync is idle"}
          </DialogDescription>
        </DialogHeader>
        {activity?.mediaLog.length ? (
          <MediaLogMessages
            messages={activity.mediaLog}
            latestRun={ticket ?? activity.mediaLog[0].run}
          />
        ) : (
          <p className="text-control text-muted-foreground">
            No media sync messages in this session.
          </p>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {ticket && (
            <Button
              variant="secondary"
              disabled={activity?.mediaStopping}
              onClick={() => stop(ticket)}
            >
              Stop media sync
            </Button>
          )}
          <DialogClose render={<Button />}>Close log</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
