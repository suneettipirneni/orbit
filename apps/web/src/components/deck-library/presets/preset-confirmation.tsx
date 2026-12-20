import type { PresetFormProps } from "./use-preset-form";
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

interface Props extends Pick<PresetFormProps, "source" | "busy" | "runAction" | "saved"> {
  /** Action requested by the caller. */
  operation: "remove" | "restore";
  /** Scheduling preset associated with this deck. */
  preset: StudyPreset;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Keep the existing deck-to-preset assignment. */
  preserveAssignment: boolean;
}

function confirmationFor({ operation, preset, preserveAssignment }: Props, replacement: number) {
  const decks = preset.decks + (preset.decks === 1 ? " deck" : " decks");
  if (operation === "restore") {
    return {
      trigger: "Restore preset defaults",
      title: `Restore ${preset.name} defaults?`,
      description: `Reset learning steps, daily limits, scheduling parameters and other preset settings for all ${decks} using this preset. The preset name, deck-specific overrides and collection-wide scheduler stay unchanged. Review due dates stay unchanged.`,
      action: "Restore defaults",
      pending: "Restoring…",
      change: { restoreDefaults: true as const },
    };
  }
  return {
    trigger: "Remove preset",
    title: `Remove ${preset.name}?`,
    description: preserveAssignment
      ? "This preset is unused. Removing it will not change any deck assignments, cards or review history."
      : `Move all ${decks} using this preset to the replacement below. Cards, review history and deck-specific overrides are kept. New-card order may change.`,
    action: preserveAssignment ? "Remove preset" : "Remove and reassign",
    pending: "Removing…",
    change: { replacementPresetId: replacement },
  };
}

export function PresetConfirmation(props: Props) {
  const { operation, source, preset, disabled, preserveAssignment, busy, runAction, saved } = props;
  const removing = operation === "remove";
  const [open, setOpen] = useState(false);
  const [replacement, setReplacement] = useState(1);
  const [error, setError] = useState("");
  const confirmation = confirmationFor(props, replacement);

  function confirm() {
    return runAction(async (signal) => {
      setError("");
      try {
        await request(
          "saveDeckPreset",
          {
            ticket: source.ticket,
            ...(preserveAssignment ? { preserveAssignment: true } : {}),
            presetId: preset.id,
            changes: {},
            ...confirmation.change,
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
        render={
          <Button variant="ghost" size="xs" disabled={disabled || (removing && preset.id === 1)} />
        }
      >
        {confirmation.trigger}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmation.title}</AlertDialogTitle>
          <AlertDialogDescription>
            {confirmation.description} You can undo this from the Edit menu.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {removing && !preserveAssignment && (
          <Field>
            <FieldLabel htmlFor="replacement-preset">Replacement preset</FieldLabel>
            <SelectField
              id="replacement-preset"
              value={replacement}
              disabled={busy}
              onValueChange={(value) => setReplacement(Number(value))}
              items={source.presets
                .filter((p) => p.id !== preset.id)
                .map((p) => ({ value: p.id, label: p.name }))}
            />
          </Field>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={removing ? "destructive" : "default"}
            disabled={busy}
            onClick={confirm}
          >
            {busy ? confirmation.pending : confirmation.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
