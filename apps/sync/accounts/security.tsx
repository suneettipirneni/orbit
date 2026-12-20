import { Button } from "@orbit/ui/button";
import { Card } from "@orbit/ui/components/ui/card";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { Fingerprint, KeyRound, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { authenticate, post, register, supportsPasskeys, type Account, type Run } from "./client";
import { AccountId, Confirm, EditName } from "@orbit/ui/components/account-controls";

const unsupported = "Passkeys need a supported browser and HTTPS or localhost.";
interface SignInProps {
  /** Runs the selected account action. */
  run: Run;
}

export function SignIn({ run }: SignInProps) {
  const [create, setCreate] = useState(false);
  const [password, setPassword] = useState(!supportsPasskeys);
  return (
    <Card className="mx-auto max-w-sm gap-5 p-6 shadow-surface">
      <div>
        <h1 className="text-display">{create ? "Create account" : "Sign in"}</h1>
        <p className="mt-1 text-reading text-subtle">
          {create
            ? "Manage access to your synced collections."
            : "Choose which devices can sync your cards."}
        </p>
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const profile = {
            email: String(data.get("email") ?? "").trim(),
            name: String(data.get("name") ?? "").trim(),
          };
          void run(() =>
            password
              ? post(create ? "auth/sign-up/email" : "auth/sign-in/email", {
                  ...profile,
                  password: data.get("password"),
                })
              : create
                ? register(profile)
                : authenticate(),
          );
        }}
      >
        {create && (
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" autoComplete="name" maxLength={80} required />
          </Field>
        )}
        {(create || password) && (
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              type="email"
              id="email"
              name="email"
              autoComplete="username"
              maxLength={254}
              required
            />
          </Field>
        )}
        {password && (
          <Field>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input
              type="password"
              name="password"
              id="password"
              autoComplete={create ? "new-password" : "current-password"}
              minLength={create ? 12 : 1}
              required
            />
            {create && <p className="text-subtle">Use at least 12 characters.</p>}
          </Field>
        )}
        {create && !password && (
          <p className="text-subtle">
            Save your passkey somewhere you can access on another device. Email recovery is
            unavailable.
          </p>
        )}
        <div className="grid gap-2">
          <Button type="submit" size="lg" className="h-10">
            {password ? (
              create ? (
                "Create account"
              ) : (
                "Sign in"
              )
            ) : (
              <>
                <Fingerprint />
                {create ? "Create a passkey" : "Sign in with a passkey"}
              </>
            )}
          </Button>
          {supportsPasskeys ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => setPassword(!password)}
            >
              {password ? "Use a passkey" : "Use a password"}
            </Button>
          ) : (
            <p>{unsupported}</p>
          )}
        </div>
      </form>
      <div className="border-t border-line pt-3 text-center">
        <Button variant="link" onClick={() => setCreate(!create)}>
          {create ? "Sign in instead" : "Create an account"}
        </Button>
      </div>
    </Card>
  );
}

interface SecurityProps {
  /** Account associated with the current session. */
  account: Account;
  /** Runs the selected account action. */
  run: Run;
}

export function Security({ account, run }: SecurityProps) {
  const last = !account.password && account.keys.length === 1;
  return (
    <div className="grid gap-5">
      <h1 className="text-display">Passkeys & account</h1>
      <Card className="gap-0 py-0 shadow-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="text-page">Passkeys</h2>
          <Button
            disabled={!supportsPasskeys}
            onClick={() => void run(() => register(), "Passkey added.")}
          >
            <Plus />
            Add passkey
          </Button>
        </div>
        {!supportsPasskeys && <p className="px-5 pb-4">{unsupported}</p>}
        {!account.keys.length && (
          <p className="px-5 pb-5 text-subtle">
            Use your screen lock or a security key to sign in without typing a password.
          </p>
        )}
        {account.keys.map((key) => (
          <div key={key.id} className="flex items-center gap-3 border-t border-line p-5">
            <KeyRound className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <h3 className="text-object">{key.name}</h3>
                <EditName
                  kind="passkey"
                  name={key.name}
                  description="Choose a name that helps you recognize this passkey."
                  save={(name) =>
                    run(() => post("auth/passkey/update-passkey", { id: key.id, name }))
                  }
                />
              </div>
              <p className="text-subtle">Added {new Date(key.createdAt).toLocaleDateString()}</p>
            </div>
            {!last && (
              <Confirm
                trigger={
                  <Button variant="ghost" size="icon" aria-label={"Remove " + key.name}>
                    <Trash2 />
                  </Button>
                }
                title="Remove passkey?"
                description={"You’ll no longer be able to sign in with " + key.name + "."}
                action="Remove passkey"
                confirm={() =>
                  void run(() => post("passkeys/remove", { id: key.id }), "Passkey removed.")
                }
              />
            )}
          </div>
        ))}
        {last && (
          <p className="border-t border-line bg-chrome px-5 py-3 text-subtle">
            This is your only sign-in method. Add a second passkey before removing it.
          </p>
        )}
      </Card>
      <Card className="p-5 shadow-surface">
        <div>
          <h2 className="text-page">{account.name}</h2>
          <p className="text-subtle">{account.email}</p>
        </div>
        <div className="grid gap-2">
          <h3 className="text-section">Account ID</h3>
          <AccountId id={account.id} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="text-subtle">Signing out everywhere pauses sync on all devices.</p>
          <Confirm
            trigger={<Button variant="outline">Sign out everywhere</Button>}
            title="Sign out everywhere?"
            description="All browser sessions will end. You’ll need to sign in and approve your devices again."
            action="Sign out everywhere"
            confirm={() => void run(() => post("auth/revoke-sessions"))}
          />
        </div>
      </Card>
    </div>
  );
}

interface DesktopApprovalProps {
  /** Account associated with the current session. */
  account: Account;
  /** Runs the selected account action. */
  run: Run;
  /** Reports completion to the caller. */
  done: () => void;
}

export function DesktopApproval({ account, run, done }: DesktopApprovalProps) {
  const [approved, setApproved] = useState(false);
  return (
    <main className="px-4 pt-[10vh]">
      <Card className="mx-auto max-w-sm gap-5 p-6">
        <img src="/icon.svg" alt="Orbit" className="size-10" />
        {approved ? (
          <>
            <h1 className="text-title">Device sign-in approved</h1>
            <p>Return to Orbit to manage devices for {account.email}.</p>
            <Button variant="outline" onClick={done}>
              Continue in browser
            </Button>
          </>
        ) : (
          <>
            <h1 className="text-title">Sign in to Orbit on your device</h1>
            <p>
              Only enter a code shown by Orbit on your own device. It will be able to manage devices
              for <strong>{account.email}</strong>.
            </p>
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const userCode = new FormData(e.currentTarget).get("code");
                if (await run(() => post("auth/device/approve", { userCode }))) setApproved(true);
              }}
            >
              <Field>
                <FieldLabel htmlFor="code">Device code</FieldLabel>
                <Input
                  className="font-mono uppercase tracking-widest"
                  name="code"
                  id="code"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  maxLength={8}
                  minLength={8}
                />
              </Field>
              <Button type="submit" size="lg">
                Approve device sign-in
              </Button>
            </form>
            <Button variant="ghost" onClick={() => void run(() => post("auth/sign-out"))}>
              Sign out
            </Button>
          </>
        )}
      </Card>
    </main>
  );
}
