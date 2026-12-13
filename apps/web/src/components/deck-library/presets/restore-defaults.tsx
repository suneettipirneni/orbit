import type { RunAction } from "@orbit/react-hooks";
import { useState } from "react";
import { Button } from "@orbit/ui/button";
import { FieldError } from "@orbit/ui/components/ui/field";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@orbit/ui/components/ui/alert-dialog";
import { request } from "../../../lib/api";
import type { StudyPreset } from "@orbit/contracts";

export function RestorePresetDefaults({
  ticket,
  preserveAssignment = false,
  preset,
  disabled,
  busy,
  runAction,
  saved,
}: {
  ticket: string;
  preserveAssignment?: boolean;
  preset: StudyPreset;
  disabled: boolean;
  busy: boolean;
  runAction: RunAction;
  saved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  async function restore() {
    return runAction(async (signal) => {
      setError("");
      try {
        await request(
          "saveDeckPreset",
          {
            ticket,
            ...(preserveAssignment ? { preserveAssignment: true } : {}),
            presetId: preset.id,
            changes: {},
            restoreDefaults: true,
          },
          signal,
        );
        setOpen(false);
        saved();
      } catch (reason) {
        setError((reason as Error).message);
      }
    });
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) {
          setOpen(value);
          setError("");
        }
      }}
    >
      <AlertDialogTrigger render={<Button size="xs" variant="ghost" disabled={disabled} />}>
        Restore preset defaults
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Restore {preset.name} defaults?</AlertDialogTitle>
          <AlertDialogDescription>
            Reset learning steps, daily limits, scheduling parameters and other preset settings for
            all {preset.decks} {preset.decks === 1 ? "deck" : "decks"} using this preset. The preset
            name, deck-specific overrides and collection-wide scheduler stay unchanged. Review due
            dates stay unchanged. You can undo this from the Edit menu.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FieldError role="alert">{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={busy} onClick={() => restore()}>
            {busy ? "Restoring…" : "Restore defaults"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
