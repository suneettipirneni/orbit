import { type RunAction } from "@orbit/react-hooks";
import { useState, type FormEvent } from "react";
import { Button } from "@orbit/ui/button";
import {
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@orbit/ui/components/ui/dialog";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import { validSyncSettings, type SyncOverview } from "@orbit/contracts";
import { request } from "../../lib/api";
import { SyncPreferenceFields } from "./sync-preference-fields";

interface SyncSettingsFormProps {
  /** Starting value before any local edits. */
  initial: SyncOverview;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Whether to show the sign-out action. */
  signOut: boolean;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}

export function SyncSettingsForm({
  initial,
  profile,
  signOut,
  busy,
  runAction,
  saved,
}: SyncSettingsFormProps) {
  const [endpoint, setEndpoint] = useState(initial.endpoint);
  const [media, setMedia] = useState(initial.mediaEnabled);
  const [error, setError] = useState("");
  const switching = initial.signedIn && endpoint.trim() !== initial.endpoint;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = event.currentTarget;
    const data = new FormData(form);
    const base = { profile, version: initial.settingsVersion };
    setError("");
    return runAction(async (signal) => {
      try {
        if (signOut) await request("disconnectSyncAccount", base, signal);
        else {
          const url = endpoint.trim();
          const fields = form.elements;
          const number = (name: string) =>
            (fields.namedItem(name) as HTMLInputElement).valueAsNumber;
          const settings = {
            endpoint: url,
            automatic: data.has("automatic"),
            mediaEnabled: media,
            periodicMinutes: media ? number("periodicMinutes") : initial.periodicMinutes,
            timeoutSeconds: number("timeoutSeconds"),
          };
          if (
            url &&
            url !== initial.endpoint &&
            (!/^https?:\/\//i.test(url) || !URL.canParse(url) || /[\s\\]/.test(url))
          ) {
            (fields.namedItem("endpoint") as HTMLInputElement).focus();
            return setError("Enter an HTTP or HTTPS server URL.");
          }
          const intervalInvalid =
            !Number.isSafeInteger(settings.periodicMinutes) || settings.periodicMinutes < 0;
          if (!validSyncSettings(settings)) {
            (
              fields.namedItem(
                intervalInvalid ? "periodicMinutes" : "timeoutSeconds",
              ) as HTMLInputElement
            ).focus();
            return setError(
              intervalInvalid
                ? "Enter a media interval of 0 or more whole minutes."
                : "Enter a timeout from 30 to 99,999 whole seconds.",
            );
          }
          await request(
            "saveSyncSettings",
            { ...base, settings, fullSync: data.has("fullSync") },
            signal,
          );
        }
        saved();
      } catch (cause) {
        setError((cause as Error).message);
      }
    });
  }
  return (
    <form
      className="flex min-h-0 flex-col"
      noValidate
      onSubmit={submit}
      onChange={() => setError("")}
    >
      <DialogHeader className="shrink-0 px-4 pt-4 pb-3">
        <DialogTitle>{signOut ? "Sign out of sync?" : "Sync settings"}</DialogTitle>
        <DialogDescription>
          {signOut
            ? `This disconnects ${initial.account || profile} from ${initial.server}. Your local collection stays on this device.`
            : `Profile · ${profile}`}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-2 overflow-y-auto px-4 pb-3 empty:hidden">
        {!signOut && (
          <FieldSet disabled={busy}>
            <SyncPreferenceFields
              initial={initial}
              endpoint={endpoint}
              media={media}
              setEndpoint={setEndpoint}
              setMedia={setMedia}
            />
          </FieldSet>
        )}
        {switching && (
          <p role="status" className="text-control">
            Changing the server signs you out. Sign in again to sync with the new server.
          </p>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
      </div>
      <DialogFooter className="m-0 shrink-0 flex-row justify-end py-2.5">
        <DialogClose render={<Button type="button" variant="secondary" disabled={busy} />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {signOut ? "Sign out" : switching ? "Save and sign out" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
