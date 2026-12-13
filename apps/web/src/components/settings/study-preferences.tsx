import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useButtonAction, type RunAction } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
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

const load = (_: unknown, signal?: AbortSignal) => request("studyPreferences", {}, signal);

export function StudyPreferenceControl({
  profile,
  refresh,
}: {
  profile: string;
  refresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { pending: saving, run: runAction } = useButtonAction();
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
            runAction={runAction}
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
  runAction: RunAction;
  close: () => void;
  saved: () => void;
};
function StudyPreferenceFields(props: FormProps) {
  const result = useBrowserDetails(load, props.profile, 0);
  return (
    <Read
      source={result.source}
      fallback={<SkeletonRows aria-label="Loading preferences" rows={3} />}
    >
      {(fields) => {
        return <PreferenceForm {...props} previous={fields} />;
      }}
    </Read>
  );
}
function PreferenceForm({
  previous,
  profile,
  busy,
  runAction,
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
      onSubmit={(e) => {
        e.preventDefault();

        const data = new FormData(e.currentTarget);
        return runAction(async (signal) => {
          setError("");
          try {
            await request(
              "saveStudyPreferences",
              {
                profile,
                previous,
                settings: {
                  rollover: Number(data.get("rollover")),
                  learnAheadSecs: Number(data.get("learnAheadSecs")),
                },
              },
              signal,
            );
            saved();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save study preferences.");
          }
        });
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
