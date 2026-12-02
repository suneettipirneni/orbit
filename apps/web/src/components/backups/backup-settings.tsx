import { useState } from "react";
import { Settings2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@orbit/ui/components/ui/dialog";
import type { BackupSettings } from "@orbit/contracts";
import { BackupSettingsForm } from "./backup-settings-form";

interface Props {
  standalone?: boolean;
  profile: string;
  settings: BackupSettings;
  refresh: () => void;
}

export function BackupSettingsControl({ profile, settings, refresh, standalone }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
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
          setBusy={setBusy}
          close={close}
        />
      </DialogContent>
    </Dialog>
  );
}
