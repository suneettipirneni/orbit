import { useRef, useState, type FormEvent } from "react";
import { RefreshCw } from "lucide-react";
import type { SyncOverview } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@orbit/ui/components/ui/dialog";
import { SignInFields } from "./sign-in-fields";
import { useSyncSignIn } from "./use-sync-sign-in";

function serverLabel(info: SyncOverview) {
  if (!info.endpoint || !URL.canParse(info.endpoint)) return info.server;
  const { origin, pathname } = new URL(info.endpoint);
  return origin + pathname.replace(/\/$/, "");
}

export function SignInDialog({
  info,
  profile,
  disabled,
  refresh,
}: {
  info: SyncOverview;
  profile: string;
  disabled: boolean;
  refresh: () => void;
}) {
  const usernameInput = useRef<HTMLInputElement>(null);
  const [initial, setInitial] = useState<SyncOverview | null>(null);
  const login = useSyncSignIn(() => {
    setInitial(null);
    refresh();
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!initial || login.busy) return;
    const fields = event.currentTarget.elements;
    const account = fields.namedItem("username") as HTMLInputElement;
    const secret = fields.namedItem("password") as HTMLInputElement;
    if (!account.value.trim() || !secret.value) {
      const missing = !account.value.trim() ? account : secret;
      login.setError({
        field: missing === secret ? "password" : "username",
        message:
          missing === secret
            ? "Enter your password."
            : initial.endpoint
              ? "Enter your username."
              : "Enter your AnkiWeb email.",
      });
      missing.focus();
      return;
    }
    void login.submit(profile, initial.settingsVersion, account.value.trim(), secret.value);
  }
  return (
    <Dialog
      open={!!initial}
      onOpenChange={(open) => {
        if (open) {
          login.setError(undefined);
          setInitial(info);
        } else void login.cancel();
      }}
    >
      <DialogTrigger render={<Button disabled={disabled} />}>
        <RefreshCw />
        Sign in to sync
      </DialogTrigger>
      <DialogContent initialFocus={usernameInput} className="p-0" showCloseButton={false}>
        {initial && (
          <form
            className="grid"
            onSubmit={submit}
            noValidate
            onChange={() => login.setError(undefined)}
          >
            <DialogHeader className="px-4 pt-4 pb-3">
              <DialogTitle>Sign in to sync</DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {profile} · {serverLabel(initial)}
              </DialogDescription>
            </DialogHeader>
            <SignInFields
              busy={login.busy}
              customServer={!!initial.endpoint}
              usernameInput={usernameInput}
              error={login.error}
              reportError={login.setError}
            />
            <DialogFooter className="m-0 flex-row justify-end py-2.5">
              <DialogClose render={<Button type="button" variant="secondary" />}>
                Cancel
              </DialogClose>
              <Button type="submit" disabled={login.busy}>
                {login.busy ? "Signing in…" : "Sign in and sync"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
