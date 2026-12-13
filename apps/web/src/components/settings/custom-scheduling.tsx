import { Skeleton, SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { useButtonAction, type RunAction } from "@orbit/react-hooks";
import { Read } from "../../lib/async-content";
import { lazy, Suspense, useState } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@orbit/ui/components/ui/field";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
const SourceCode = lazy(() => import("../source-code/source-code"));
const load = (_: unknown, signal?: AbortSignal) => request("customScheduling", {}, signal);

export function CustomSchedulingControl({
  profile,
  refresh,
}: {
  profile: string;
  refresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { pending: busy, run: runAction } = useButtonAction();
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) setOpen(value);
      }}
    >
      <DialogTrigger render={<Button variant="secondary" />}>Edit rules</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Custom scheduling</DialogTitle>
          <DialogDescription>
            Collection-wide rules for {profile}. Applies to every deck.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <LoadRules
            profile={profile}
            busy={busy}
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
interface Props {
  profile: string;
  busy: boolean;
  runAction: RunAction;
  close: () => void;
  saved: () => void;
}
function LoadRules(props: Props) {
  const result = useBrowserDetails(load, props.profile, 0);
  return (
    <Read source={result.source} fallback={<SkeletonRows aria-label="Loading rules" rows={3} />}>
      {(fields) => {
        return <RuleForm {...props} previous={fields.source} />;
      }}
    </Read>
  );
}
function RuleForm({
  profile,
  busy,
  runAction,
  close,
  saved,
  previous,
}: Props & { previous: string }) {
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
