import { useAsyncRead } from "@orbit/react-hooks";
import { Skeleton, SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { ProfileDialog, type ProfileFormProps, type ProfileControlProps } from "./profile-dialog";
import { Read } from "../../lib/async-content";
import { lazy, Suspense, useState } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import { Button } from "@orbit/ui/button";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@orbit/ui/components/ui/field";
import { request } from "../../lib/api";
const SourceCode = lazy(() => import("../source-code/source-code"));
const load = (_: unknown, signal?: AbortSignal) => request("customScheduling", {}, signal);

export function CustomSchedulingControl({ profile, refresh }: ProfileControlProps) {
  return (
    <ProfileDialog
      profile={profile}
      refresh={refresh}
      trigger="Edit rules"
      title="Custom scheduling"
      description={<>Collection-wide rules for {profile}. Applies to every deck.</>}
      className="sm:max-w-2xl"
      form={LoadRules}
    />
  );
}

export function LoadRules(props: ProfileFormProps) {
  const result = useAsyncRead(load, props.profile, 0);
  return (
    <Read source={result.source} fallback={<SkeletonRows aria-label="Loading rules" rows={3} />}>
      {(fields) => {
        return <RuleForm {...props} previous={fields.source} />;
      }}
    </Read>
  );
}
interface RuleFormProps extends ProfileFormProps {
  /** Value before this change. */
  previous: string;
}

export function RuleForm({ profile, busy, runAction, close, saved, previous }: RuleFormProps) {
  const [source, setSource] = useState(previous);
  const [error, setError] = useState("");
  useExitGuard("Custom scheduling", source !== previous, busy);
  return (
    <form
      className="flex min-h-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();

        return runAction(async (signal) => {
          setError("");
          try {
            await request("saveCustomScheduling", { profile, previous, source }, signal);
            saved();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save rules.");
          }
        });
      }}
    >
      <FieldGroup>
        <Field data-invalid={!!error} data-disabled={busy}>
          <FieldLabel htmlFor="custom-scheduling-source">JavaScript</FieldLabel>
          <FieldDescription>
            Modify states and customData using ctx. Leave empty to use the standard scheduler.
            Saving checks syntax without running the rules.
          </FieldDescription>
          <div className="max-h-[45vh] overflow-auto [&_.tiptap]:min-h-56">
            <Suspense
              fallback={
                <Skeleton role="status" aria-label="Opening editor" className="h-48 w-full" />
              }
            >
              <SourceCode
                id="custom-scheduling-source"
                kind="javascript"
                label="Custom scheduling JavaScript"
                value={source}
                change={setSource}
                invalid={!!error}
                disabled={busy}
              />
            </Suspense>
          </div>
          {error && <FieldError>{error}</FieldError>}
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="secondary" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || source === previous}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
