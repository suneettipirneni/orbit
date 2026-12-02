import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import type { ReactNode } from "react";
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

interface Props {
  title: string;
  message: string;
  action?: string | null;
  dismissLabel?: string;
  children?: ReactNode;
  error?: string;
  busy?: boolean;
  answer: (accepted: boolean) => void;
}

export function DesktopMessage({
  title,
  message,
  action,
  dismissLabel,
  error,
  busy,
  answer,
  children,
}: Props) {
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open && !busy) answer(false);
      }}
    >
      <DialogContent showCloseButton={false} className="flex flex-col overflow-hidden p-0">
        <div className="min-h-0 space-y-3 overflow-y-auto p-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="wrap-anywhere whitespace-pre-line">
              {message}
            </DialogDescription>
          </DialogHeader>
          {children}
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="m-0 shrink-0 flex-row flex-wrap justify-end py-2.5">
          <DialogClose
            render={<Button variant={action ? "secondary" : "default"} disabled={busy} />}
          >
            {dismissLabel ?? (action ? "Cancel" : "Close")}
          </DialogClose>
          {action && (
            <Button disabled={busy} onClick={() => answer(true)}>
              {action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
