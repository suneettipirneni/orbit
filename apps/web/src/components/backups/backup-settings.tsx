import { useButtonAction } from "@orbit/react-hooks";
import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@orbit/ui/components/ui/dialog";
import type { BackupSettings } from "@orbit/contracts";
import { BackupSettingsForm } from "./backup-settings-form";

interface Props {
  /** Whether this view runs independently of the workspace. */
  standalone?: boolean;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Configuration saved for this operation. */
  settings: BackupSettings;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function BackupSettingsControl({ profile, settings, refresh, standalone }: Props) {
  const [open, setOpen] = useState(false);
  const { pending: busy, run: runAction } = useButtonAction();
  function close() {
    setOpen(false);
    refresh();
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (next) setOpen(true);
        else close();
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant={standalone ? "secondary" : "ghost"}
            size={standalone ? "default" : "sm"}
            className={standalone ? undefined : "px-0 text-control"}
            aria-label="Backup retention settings"
            title="Backup retention settings"
          />
        }
      >
        {standalone ? (
          <>
            <Settings2 /> Retention
          </>
        ) : (
          <>
            Retention <Settings2 />
          </>
        )}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <BackupSettingsForm
          initial={settings}
          profile={profile}
          busy={busy}
          runAction={runAction}
          close={close}
        />
      </DialogContent>
    </Dialog>
  );
}
