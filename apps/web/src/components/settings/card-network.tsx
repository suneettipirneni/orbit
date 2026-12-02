import { useState } from "react";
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@orbit/ui/components/ui/field";
import { Textarea } from "@orbit/ui/components/ui/textarea";
import { request } from "../../lib/api";
import { useBrowserDetails } from "../card-browser/use-note-fields";
const load = () => request("cardNetworkSettings", {});

export function CardNetworkControl({ profile, refresh }: { profile: string; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="secondary" />}>Manage domains</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Card network access</DialogTitle>
          <DialogDescription>
            Choose which domains card scripts in {profile} may contact. Approved domains may receive
            content sent by those scripts.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <LoadDomains
            profile={profile}
            busy={busy}
            setBusy={setBusy}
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
  setBusy: (busy: boolean) => void;
  close: () => void;
  saved: () => void;
}
function LoadDomains(props: Props) {
  const result = useBrowserDetails(load, props.profile, 0);
  if (!result.fields)
    return (
      <p role={result.error ? "alert" : "status"}>{result.error ?? "Loading approved domains…"}</p>
    );
  if (result.fields.profile !== props.profile)
    return <p role="alert">The active profile changed. Reopen network settings.</p>;
  return <DomainForm {...props} previous={result.fields.domains} />;
}
function DomainForm({
  profile,
  previous,
  busy,
  setBusy,
  close,
  saved,
}: Props & { previous: string[] }) {
  const [value, setValue] = useState(previous.join("\n"));
  const [error, setError] = useState("");
  useExitGuard("Card network access", value !== previous.join("\n"), busy);
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          await request("saveCardNetworkSettings", {
            profile,
            previous,
            domains: value
              .split("\n")
              .map((line) => line.trim())
              .filter(Boolean),
          });
          saved();
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Could not save approved domains.");
        } finally {
          setBusy(false);
        }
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
