import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { ProfileDialog, type ProfileFormProps, type ProfileControlProps } from "./profile-dialog";
import { Read } from "../../lib/async-content";
import { useState } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import { Button } from "@orbit/ui/button";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@orbit/ui/components/ui/field";
import { Textarea } from "@orbit/ui/components/ui/textarea";
import { request } from "../../lib/api";
const load = (_: unknown, signal?: AbortSignal) => request("cardNetworkSettings", {}, signal);

export function CardNetworkControl({ profile, refresh }: ProfileControlProps) {
  return (
    <ProfileDialog
      profile={profile}
      refresh={refresh}
      trigger="Manage domains"
      title="Card network access"
      description={
        <>
          Choose which domains card scripts in {profile} may contact. Approved domains may receive
          content sent by those scripts.
        </>
      }
      form={LoadDomains}
    />
  );
}

export function LoadDomains(props: ProfileFormProps) {
  const result = useAsyncRead(load, props.profile, 0);
  return (
    <Read
      source={result.source}
      fallback={<SkeletonRows aria-label="Loading approved domains" rows={3} />}
    >
      {(fields) => {
        if (fields.profile !== props.profile)
          return <p role="alert">The active profile changed. Reopen network settings.</p>;
        return <DomainForm {...props} previous={fields.domains} />;
      }}
    </Read>
  );
}
interface DomainFormProps extends ProfileFormProps {
  /** Value before this change. */
  previous: string[];
}

export function DomainForm({ profile, previous, busy, runAction, close, saved }: DomainFormProps) {
  const [value, setValue] = useState(previous.join("\n"));
  const [error, setError] = useState("");
  useExitGuard("Card network access", value !== previous.join("\n"), busy);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();

        return runAction(async (signal) => {
          setError("");
          try {
            await request(
              "saveCardNetworkSettings",
              {
                profile,
                previous,
                domains: value
                  .split("\n")
                  .map((line) => line.trim())
                  .filter(Boolean),
              },
              signal,
            );
            saved();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not save approved domains.");
          }
        });
      }}
    >
      <Field data-invalid={!!error} data-disabled={busy}>
        <FieldLabel htmlFor="card-approved-domains">Approved domains</FieldLabel>
        <FieldDescription>
          One exact domain per line, such as api.example.com. HTTPS only; subdomains need their own
          entry. Leave empty to keep card scripts offline.
        </FieldDescription>
        <Textarea
          id="card-approved-domains"
          rows={5}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={busy}
          aria-invalid={!!error}
          spellCheck={false}
          autoCapitalize="none"
        />
        <FieldDescription>
          Applies to this profile on this Mac. Removing a domain blocks new requests from open
          cards. Requests already sent cannot be recalled.
        </FieldDescription>
        {error && <FieldError>{error}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="button" variant="secondary" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || value === previous.join("\n")}>
          {busy ? "Saving…" : "Save domains"}
        </Button>
      </DialogFooter>
    </form>
  );
}
