import { useEffect, useState } from "react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import { currentExitGuards } from "./use-exit-guard";

declare global {
  interface Window {
    /** Desktop bridge for quit. */
    orbitQuit?: {
      respond: (id: string, accepted: boolean) => void;
      ready: (ready: boolean) => void;
    };
  }
}

function useDesktopExit() {
  const [pending, setPending] = useState<{ id: string; labels: string[] }>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const request = (event: Event) => {
      const id: unknown = (event as CustomEvent).detail;
      if (typeof id !== "string") return;
      const guards = currentExitGuards();
      if (guards.some((guard) => guard.busy)) {
        window.orbitQuit?.respond(id, false);
        window.dispatchEvent(
          new CustomEvent("orbit:notice", {
            detail: {
              title: "Finish the current operation",
              message: "Wait for saving or uploading to finish, then try closing Orbit again.",
            },
          }),
        );
      } else if (!guards.length) window.orbitQuit?.respond(id, true);
      else setPending({ id, labels: [...new Set(guards.map((guard) => guard.label))] });
    };
    window.addEventListener("orbit:requestQuit", request, { signal });
    window.orbitQuit?.ready(true);
    return () => {
      controller.abort();
      window.orbitQuit?.ready(false);
    };
  }, []);
  function respond(accepted: boolean) {
    if (!pending) return;
    if (accepted && currentExitGuards().some((guard) => guard.busy)) return;
    window.orbitQuit?.respond(pending.id, accepted);
    setPending(undefined);
  }
  return { pending, respond };
}

export function DesktopExit() {
  const { pending, respond } = useDesktopExit();
  return (
    <Dialog
      open={!!pending}
      onOpenChange={(open) => {
        if (!open) respond(false);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard unsaved changes?</DialogTitle>
          <DialogDescription>
            {pending?.labels.join(", ")} has unsaved changes. Keep editing to save your work, or
            discard these changes and continue closing this workspace.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={() => respond(false)}>
            Keep editing
          </Button>
          <Button variant="destructive" onClick={() => respond(true)}>
            Discard and continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
