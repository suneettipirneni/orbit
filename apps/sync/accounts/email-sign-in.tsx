import { Button } from "@orbit/ui/button";
import { Card } from "@orbit/ui/components/ui/card";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { Fingerprint } from "lucide-react";
import { useState } from "react";
import { authenticate, post, supportsPasskeys, type Run } from "./client";

// First sign-in creates the account only after proof of mailbox access.
// Keep the desktop approval code on its separate screen after sign-in.
interface EmailSignInProps {
  /** Runs the selected account action. */
  run: Run;
}

export function EmailSignIn({ run }: EmailSignInProps) {
  const [address, setAddress] = useState("");
  const [sent, setSent] = useState(false);
  async function send() {
    if (await run(() => post("auth/email-otp/send-verification-otp", { email: address })))
      setSent(true);
  }
  return (
    <Card className="mx-auto max-w-sm gap-5 p-6 shadow-surface">
      <div>
        <h1 className="text-display">{sent ? "Check your email" : "Sign in to Orbit"}</h1>
        <p className="mt-1 text-reading text-subtle">
          {sent
            ? "If " +
              address +
              " is invited, your six-digit code will arrive shortly. It expires in five minutes."
            : "Enter the email address invited to the private beta."}
        </p>
      </div>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!sent) return void send();
          const otp = new FormData(event.currentTarget).get("otp");
          void run(() => post("auth/sign-in/email-otp", { email: address, otp }));
        }}
      >
        {sent ? (
          <Field key="otp">
            <FieldLabel htmlFor="otp">Email code</FieldLabel>
            <Input
              id="otp"
              name="otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              maxLength={6}
            />
          </Field>
        ) : (
          <Field key="email">
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              required
              maxLength={254}
            />
          </Field>
        )}
        <Button type="submit" size="lg">
          {sent ? "Sign in" : "Email me a code"}
        </Button>
      </form>
      {sent ? (
        <div className="flex justify-between">
          <Button variant="link" onClick={() => setSent(false)}>
            Change email
          </Button>
          <Button variant="link" onClick={() => void send()}>
            Send again
          </Button>
        </div>
      ) : (
        supportsPasskeys && (
          <Button variant="outline" onClick={() => void run(authenticate)}>
            <Fingerprint />
            Sign in with a passkey
          </Button>
        )
      )}
    </Card>
  );
}
