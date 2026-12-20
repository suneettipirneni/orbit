import { useButtonAction } from "@orbit/react-hooks";
import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@orbit/ui/components/ui/dialog";

import type { SyncOverview } from "@orbit/contracts";
import { SyncSettingsForm } from "./sync-settings-form";

interface Props {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Snapshot used to populate the details view. */
  info: SyncOverview;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Whether to show the sign-out action. */
  signOut?: boolean;
}

export function SyncSettingsDialog({ profile, info, disabled, refresh, signOut = false }: Props) {
  const [initial, setInitial] = useState<SyncOverview | null>(null);
  const { pending: busy, run: runAction } = useButtonAction();
  return (
    <Dialog
      open={!!initial}
      onOpenChange={(open) => {
        if (busy) return;
        setInitial(open ? info : null);
        if (!open) refresh();
      }}
    >
      <DialogTrigger
        render={<Button variant={signOut ? "ghost" : "secondary"} disabled={disabled} />}
      >
        {signOut ? (
          "Sign out"
        ) : (
          <>
            <Settings2 />
            Configure
          </>
        )}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="flex flex-col overflow-hidden p-0">
        {initial && (
          <SyncSettingsForm
            initial={initial}
            profile={profile}
            signOut={signOut}
            busy={busy}
            runAction={runAction}
            saved={() => {
              setInitial(null);
              refresh();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
