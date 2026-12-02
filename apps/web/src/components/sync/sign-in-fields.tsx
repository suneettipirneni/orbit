import type { Ref } from "react";
import { ExternalLink } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { FieldSet, Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { request } from "../../lib/api";
import type { SignInError } from "./use-sync-sign-in";

export function SignInFields({
  busy,
  customServer,
  usernameInput,
  error,
  reportError,
}: {
  busy: boolean;
  customServer: boolean;
  usernameInput: Ref<HTMLInputElement>;
  error?: SignInError;
  reportError: (error: SignInError) => void;
}) {
  return (
    <FieldSet className="gap-3 px-4 pb-4" disabled={busy}>
      <Field className="gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor="sync-username">
            {customServer ? "Username" : "AnkiWeb email"}
          </FieldLabel>
          {!customServer && (
            <Button
              type="button"
              size="sm"
              variant="link"
              className="h-auto p-0"
              onClick={() =>
                request("registerAnkiWeb", {}).catch((cause: Error) =>
                  reportError({ message: cause.message }),
                )
              }
            >
              Create account <ExternalLink aria-hidden="true" className="size-3" />
            </Button>
          )}
        </div>
        <Input
          ref={usernameInput}
          id="sync-username"
          name="username"
          aria-invalid={error?.field === "username" || undefined}
          aria-describedby={error?.field === "username" ? "sync-field-error" : undefined}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          inputMode={customServer ? "text" : "email"}
          required
        />
        {error?.field === "username" && (
          <FieldError id="sync-field-error" role="alert">
            {error.message}
          </FieldError>
        )}
      </Field>
      <Field className="gap-1">
        <FieldLabel htmlFor="sync-password">Password</FieldLabel>
        <Input
          id="sync-password"
          name="password"
          aria-invalid={error?.field === "password" || undefined}
          aria-describedby={error?.field === "password" ? "sync-field-error" : undefined}
          type="password"
          autoComplete="current-password"
          required
        />
        {error?.field === "password" && (
          <FieldError id="sync-field-error" role="alert">
            {error.message}
          </FieldError>
        )}
      </Field>
      {error && !error.field && <FieldError role="alert">{error.message}</FieldError>}
    </FieldSet>
  );
}
