import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { ProfileDialog, type ProfileFormProps, type ProfileControlProps } from "./profile-dialog";
import { Read } from "../../lib/async-content";
import { useState } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import type { StudyPreferences } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { request } from "../../lib/api";

const load = (_: unknown, signal?: AbortSignal) => request("studyPreferences", {}, signal);

export function StudyPreferenceControl({ profile, refresh }: ProfileControlProps) {
  return (
    <ProfileDialog
      profile={profile}
      refresh={refresh}
      trigger="Configure"
      title="Study preferences"
      description={profile}
      form={StudyPreferenceFields}
    />
  );
}

export function StudyPreferenceFields(props: ProfileFormProps) {
  const result = useAsyncRead(load, props.profile, 0);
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
interface PreferenceFormProps extends ProfileFormProps {
  /** Value before this change. */
  previous: StudyPreferences;
}

export function PreferenceForm({
  previous,
  profile,
  busy,
  runAction,
  close,
  saved,
}: PreferenceFormProps) {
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
