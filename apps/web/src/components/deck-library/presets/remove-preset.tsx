import type { RunAction } from "@orbit/react-hooks";
import { useState } from "react";
import { Button } from "@orbit/ui/button";
import { Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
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
import type { StudyPreset } from "@orbit/contracts";
import { request } from "../../../lib/api";

export function RemovePreset({
  ticket,
  preserveAssignment = false,
  preset,
  presets,
  disabled,
  busy,
  runAction,
  saved,
}: {
  ticket: string;
  preserveAssignment?: boolean;
  preset: StudyPreset;
  presets: StudyPreset[];
  disabled: boolean;
  busy: boolean;
  runAction: RunAction;
  saved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [replacement, setReplacement] = useState(1);
  const [error, setError] = useState("");
  async function remove() {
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
            replacementPresetId: replacement,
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
      <AlertDialogTrigger
        render={<Button variant="ghost" size="xs" disabled={disabled || preset.id === 1} />}
      >
        Remove preset
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {preset.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {preserveAssignment ? (
              "This preset is unused. Removing it will not change any deck assignments, cards or review history. You can undo this from the Edit menu."
            ) : (
              <>
                Move all {preset.decks} {preset.decks === 1 ? "deck" : "decks"} using this preset to
                the replacement below. Cards, review history and deck-specific overrides are kept.
                New-card order may change. You can undo this from the Edit menu.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {!preserveAssignment && (
          <Field>
            <FieldLabel htmlFor="replacement-preset">Replacement preset</FieldLabel>
            <SelectField
              id="replacement-preset"
              value={replacement}
              disabled={busy}
              onValueChange={(value) => setReplacement(Number(value))}
              items={presets
                .filter((p) => p.id !== preset.id)
                .map((p) => ({ value: p.id, label: p.name }))}
            />
          </Field>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={() => remove()}>
            {busy ? "Removing…" : preserveAssignment ? "Remove preset" : "Remove and reassign"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
