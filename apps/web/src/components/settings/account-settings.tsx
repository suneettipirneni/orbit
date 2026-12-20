import { useAsyncRead, useTimeout, withCleanup } from "@orbit/react-hooks";
import { PairingDialog } from "./pairing-dialog";
import { useState } from "react";
import { ArrowUpRight, Cloud, Fingerprint, Laptop, UserRound, RefreshCw } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Field, FieldLabel, FieldSet } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { AccountId, Confirm } from "@orbit/ui/components/account-controls";
import { CollectionCard } from "@orbit/ui/components/sync-devices";
import type { AccountAction, AccountPreferences, SyncOverview } from "@orbit/contracts";
import {
  useSyncClient,
  useSyncStatus,
  useSyncPaused,
  useProfilePause,
} from "@orbit/sync-client/react";
import { SettingsRow } from "./settings-row";

declare global {
  interface Window {
    /** Desktop bridge for account. */
    orbitAccount?: {
      pause(paused?: boolean): Promise<boolean | null>;
      run(input: AccountAction): Promise<AccountPreferences>;
    };
  }
}

interface AccountSettingsProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Orbit synchronization state for this profile. */
  orbit?: SyncOverview["orbit"];
}

async function readPreferences() {
  return window.orbitAccount?.run({ action: "read" });
}
export function AccountSettings({ profile, orbit }: AccountSettingsProps) {
  const initial = useAsyncRead(readPreferences, profile);
  const [updated, setState] = useState<AccountPreferences>();
  const state = updated ?? initial.data;
  const [scanning, scan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setError] = useState<string>();
  const error = failure ?? (initial.error ? "Couldn’t load account preferences." : state?.error);
  const client = useSyncClient();
  const status = useSyncStatus((s) => s);
  const paused = useSyncPaused();
  const pause = useProfilePause();
  const account = state?.account;
  const code = state?.code;

  async function run(input: AccountAction) {
    const bridge = window.orbitAccount;
    if (!bridge) return false;
    const visible = input.action !== "poll" && input.action !== "read";
    if (visible) setBusy(true);
    return withCleanup(
      async () => {
        try {
          const result = await bridge.run(input);
          setError(result.error ?? "");
          setState((old) =>
            result.error && (old ?? state)?.account && result.origin === (old ?? state)?.origin
              ? (old ?? state)
              : result,
          );
          if (input.action === "change" && !paused) client.syncNow();
          return !result.error;
        } catch {
          setError("Couldn’t load your account settings. Try again.");
          return false;
        }
      },
      () => {
        if (visible) setBusy(false);
      },
    );
  }
  useTimeout(state, state?.code ? 5200 : null, () => void run({ action: "poll" }));
  const detail = paused
    ? "Paused on this Mac"
    : status.accessDenied
      ? "Waiting for device approval"
      : status.offline
        ? "Offline"
        : status.lastSync
          ? "Last synced " + new Date(status.lastSync).toLocaleString()
          : "Connecting…";
  return (
    <section aria-label="Account preferences" className="min-w-0 flex-1">
      <h2 className="text-object">Account</h2>
      {(scanning || state?.pairing) && (
        <PairingDialog
          value={state?.pairing}
          join={(code) => run({ action: "join", code })}
          close={() => {
            scan(false);
            setState((old) => ({ ...(old ?? state), pairing: undefined }));
          }}
        />
      )}
      <FieldSet className="block min-w-0" disabled={busy} aria-busy={busy}>
        <div className="settings-rows">
          {!state && !error ? (
            <p className="py-4 text-control" role="status">
              Loading account…
            </p>
          ) : account ? (
            <>
              <SettingsRow
                icon={UserRound}
                label={account.name}
                value={account.email + " · " + state.origin}
              >
                <Confirm
                  trigger={<Button variant="secondary">Sign out</Button>}
                  title="Sign out on this Mac?"
                  description="Access approved from this desktop session will pause. Your local cards and edits stay on this Mac."
                  action="Sign out"
                  confirm={() => void run({ action: "signOut" })}
                />
              </SettingsRow>
              <SettingsRow
                icon={Fingerprint}
                tone="violet"
                label="Passkeys"
                value={account.keys.length === 1 ? "1 passkey" : account.keys.length + " passkeys"}
              >
                <Button variant="secondary" onClick={() => void run({ action: "passkeys" })}>
                  Manage passkeys <ArrowUpRight />
                </Button>
              </SettingsRow>
              {!account.collections.length && (
                <div className="grid gap-2 py-4 text-control">
                  <p>Share your account ID with your sync host to link a collection.</p>
                  <AccountId id={account.id} />
                </div>
              )}
              {state.memoryOnly && (
                <p className="py-3 text-control">
                  Secure storage is unavailable. This sign-in lasts until you quit Orbit.
                </p>
              )}
            </>
          ) : code ? (
            <div className="grid gap-3 py-4">
              <h3 className="text-object">Connect this Mac</h3>
              <p className="text-control text-subtle">
                Sign in at {state.origin} with your passkey or password. Enter this code in your
                browser within five minutes.
              </p>
              <div className="w-fit">
                <AccountId id={code} desktopCode />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void run({ action: "verify" })}>
                  Continue in browser <ArrowUpRight />
                </Button>
                <Button variant="ghost" onClick={() => void run({ action: "cancel" })}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : state?.origin && error ? (
            <SettingsRow icon={Cloud} label="Account unavailable" value={state.origin}>
              <Button variant="secondary" onClick={() => void run({ action: "read" })}>
                Retry
              </Button>
            </SettingsRow>
          ) : (
            <form
              className="grid gap-4 py-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run({
                  action: "begin",
                  origin: String(new FormData(e.currentTarget).get("origin")),
                });
              }}
            >
              <div className="flex items-center gap-3">
                <span className="preference-icon shrink-0">
                  <Fingerprint className="size-4" />
                </span>
                <div>
                  <h3 className="text-section">Orbit Sync account</h3>
                  <p className="mt-0.5 text-control text-muted-foreground">
                    Sign in to sync this profile or manage devices. You can keep studying offline
                    without an account.
                  </p>
                </div>
              </div>
              <Field>
                <FieldLabel htmlFor="account-server">Account server</FieldLabel>
                <div className="flex w-full flex-wrap items-center gap-2">
                  <Input
                    className="min-w-0 flex-1 basis-48"
                    id="account-server"
                    type="url"
                    name="origin"
                    defaultValue={state?.origin ?? "https://orbit-sync.suneettipirneni.workers.dev"}
                    required
                    placeholder="https://sync.example.com"
                  />
                  <Button type="submit">Sign in or create account</Button>
                </div>
              </Field>
            </form>
          )}
        </div>
        {error && (
          <p className="mt-3 text-control text-destructive" role="alert">
            {error}
          </p>
        )}
        <h2 className="mt-6 text-object">Sync on this Mac</h2>
        <div className="settings-rows">
          {orbit ? (
            <>
              <SettingsRow icon={Cloud} tone="mint" label={profile} value={detail}>
                <div className="flex gap-2">
                  {!paused && (
                    <Button variant="outline" onClick={() => client.syncNow()}>
                      <RefreshCw />
                      Sync now
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={pause.state === "loading" || pause.state === "saving"}
                    onClick={() =>
                      pause.state === "error" ? pause.retry() : void pause.setPaused(!paused)
                    }
                  >
                    {pause.state === "error"
                      ? "Check sync setting"
                      : paused
                        ? "Resume sync"
                        : "Pause sync"}
                  </Button>
                </div>
              </SettingsRow>
              <SettingsRow
                icon={Laptop}
                tone="slate"
                label="Device ID"
                value="Match this ID before approving this Mac."
              >
                <code className="select-all text-control">{state?.device}</code>
              </SettingsRow>
            </>
          ) : (
            <SettingsRow
              icon={Laptop}
              tone="slate"
              label={profile}
              value={
                account?.canProvision
                  ? "Create an encrypted synced copy of this profile. The original stays on this Mac."
                  : "This profile is local. Signing in leaves your sync settings unchanged."
              }
            >
              {account?.canProvision ? (
                <Confirm
                  trigger={<Button>Start syncing</Button>}
                  title="Start syncing this profile?"
                  description={
                    "Orbit will close this profile, upload an encrypted copy to " +
                    state?.origin +
                    " and reopen the synced copy. Keep Orbit open until setup finishes."
                  }
                  action="Start syncing"
                  confirm={() => void run({ action: "provision" })}
                />
              ) : null}
            </SettingsRow>
          )}
          {state && !state.device && (
            <SettingsRow
              icon={Laptop}
              label="Pair from another device"
              value="Open Orbit Sync on your other device and show its private QR code."
            >
              <Button variant="secondary" onClick={() => scan(true)}>
                Scan QR code
              </Button>
            </SettingsRow>
          )}
          {state?.invitation && account && (
            <SettingsRow
              icon={Laptop}
              label="Pair another device"
              value="Approve a single-use code for your other device. Scan it in Orbit Sync."
            >
              <Button variant="secondary" onClick={() => void run({ action: "showCode" })}>
                Show QR code
              </Button>
            </SettingsRow>
          )}
        </div>
        {account && (
          <div className="mt-6 grid gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-object">Devices</h2>
              <Button size="sm" variant="ghost" onClick={() => void run({ action: "read" })}>
                <RefreshCw />
                Refresh
              </Button>
            </div>
            {!account.collections.length && (
              <p className="text-control text-subtle">
                {account.canProvision
                  ? "Start syncing a local profile to add your first collection."
                  : "No collections yet. Refresh once your host links your collection."}
              </p>
            )}
            {account.collections.map((collection) => (
              <CollectionCard
                key={collection.id}
                collection={collection}
                localId={state.device}
                change={(change) => run({ action: "change", change })}
              />
            ))}
          </div>
        )}
      </FieldSet>
    </section>
  );
}
