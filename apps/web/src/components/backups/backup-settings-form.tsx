import { type RunAction } from "@orbit/react-hooks";
import { useState, type FormEvent } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import { Button } from "@orbit/ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@orbit/ui/components/ui/input-group";
import { backupSettingMaximum, backupSettingMinimum, type BackupSettings } from "@orbit/contracts";
import { request } from "../../lib/api";

const labels = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  minimumMinutes: "Minimum time between backups",
} as const;

interface BackupSettingsFormProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Starting value before any local edits. */
  initial: BackupSettings;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Dismisses the current surface. */
  close: () => void;
}

export function BackupSettingsForm({
  profile,
  initial,
  busy,
  runAction,
  close,
}: BackupSettingsFormProps) {
  const [previous] = useState(initial);
  const [dirty, setDirty] = useState(false);
  useExitGuard("Backup settings", dirty, busy);
  const [error, setError] = useState<{ message: string; field?: keyof BackupSettings }>();
  function numberField(key: keyof BackupSettings) {
    return {
      id: "backup-" + key,
      name: key,
      type: "number",
      min: backupSettingMinimum[key],
      max: backupSettingMaximum,
      step: 1,
      required: true,
      defaultValue: previous[key],
      "aria-invalid": error?.field === key || undefined,
      "aria-describedby": error?.field === key ? "backup-setting-error" : undefined,
    };
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const settings = { ...previous };
    for (const key of Object.keys(labels) as (keyof BackupSettings)[]) {
      const input = event.currentTarget.elements.namedItem(key) as HTMLInputElement;
      if (!input.validity.valid) {
        setError({
          field: key,
          message: `${labels[key]} must be a whole number from ${input.min} to 9,999.`,
        });
        input.focus();
        return;
      }
      settings[key] = input.valueAsNumber;
    }
    return runAction(async (signal) => {
      try {
        await request("saveBackupSettings", { profile, previous, settings }, signal);
        close();
      } catch (reason) {
        setError({
          message: reason instanceof Error ? reason.message : "Could not save backup settings.",
        });
      }
    });
  }
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={save}
      onChange={(event) => {
        setError(undefined);
        const data = new FormData(event.currentTarget);
        setDirty(
          (Object.keys(labels) as (keyof BackupSettings)[]).some(
            (key) => String(data.get(key)) !== String(previous[key]),
          ),
        );
      }}
    >
      <DialogHeader>
        <DialogTitle>Backup settings</DialogTitle>
        <DialogDescription>Automatic backups for {profile}</DialogDescription>
      </DialogHeader>
      <FieldSet disabled={busy} className="gap-2">
        <FieldLegend variant="label">Backups to keep</FieldLegend>
        <FieldGroup className="grid grid-cols-3 gap-2">
          {(["daily", "weekly", "monthly"] as const).map((key) => (
            <Field key={key} className="min-w-0 gap-1">
              <FieldLabel htmlFor={"backup-" + key}>{labels[key]}</FieldLabel>
              <Input {...numberField(key)} />
            </Field>
          ))}
        </FieldGroup>
      </FieldSet>
      <Field orientation="horizontal" className="grid grid-cols-3 gap-2">
        <FieldLabel htmlFor="backup-minimumMinutes" className="col-span-2">
          {labels.minimumMinutes}
        </FieldLabel>
        <InputGroup className="min-w-0">
          <InputGroupInput disabled={busy} {...numberField("minimumMinutes")} />
          <InputGroupAddon align="inline-end">
            <InputGroupText>min</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </Field>
      {error && (
        <FieldError id="backup-setting-error" className="">
          {error.message}
        </FieldError>
      )}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="secondary" disabled={busy} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
