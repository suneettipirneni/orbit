import { useState } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import type { StudyPreferences } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";

const load = () => request("studyPreferences", {});

export function StudyPreferenceControl({
  profile,
  refresh,
}: {
  profile: string;
  refresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="secondary" />}>Configure</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Study preferences</DialogTitle>
          <DialogDescription>{profile}</DialogDescription>
        </DialogHeader>
        {open && (
          <StudyPreferenceFields
            profile={profile}
            busy={saving}
            setBusy={setSaving}
            close={() => setOpen(false)}
            saved={() => {
              setOpen(false);
              refresh();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
type FormProps = {
  profile: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  close: () => void;
  saved: () => void;
};
function StudyPreferenceFields(props: FormProps) {
  const result = useBrowserDetails(load, props.profile, 0);
  if (!result.fields)
    return <p role={result.error ? "alert" : "status"}>{result.error ?? "Loading preferences…"}</p>;
  return <PreferenceForm {...props} previous={result.fields} />;
}
function PreferenceForm({
  previous,
  profile,
  busy,
  setBusy,
  close,
  saved,
}: FormProps & { previous: StudyPreferences }) {
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  useExitGuard("Study preferences", dirty, busy);
  return (
    <form
      onChange={(event) => {
        const data = new FormData(event.currentTarget);
        setDirty(
          ["rollover", "learnAheadSecs"].some(
            (key) => String(data.get(key)) !== String(previous[key as keyof StudyPreferences]),
          ),
        );
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          await request("saveStudyPreferences", {
            profile,
            previous,
            settings: {
              rollover: Number(data.get("rollover")),
              learnAheadSecs: Number(data.get("learnAheadSecs")),
            },
          });
          saved();
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Could not save study preferences.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <FieldGroup className="mb-5">
        <Field>
          <FieldLabel htmlFor="day-start">Next day starts at hour (0–23)</FieldLabel>
          <Input
            id="day-start"
            name="rollover"
            type="number"
            min={0}
            max={23}
            required
            defaultValue={previous.rollover}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="learn-ahead">Learn ahead limit (seconds)</FieldLabel>
          <Input
            id="learn-ahead"
            name="learnAheadSecs"
            type="number"
            min={0}
            max={86400}
            required
            defaultValue={previous.learnAheadSecs}
          />
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="secondary" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          Save changes
        </Button>
      </DialogFooter>
    </form>
  );
}
