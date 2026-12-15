import { Suspense, useState } from "react";
import { useAttachmentHistory } from "@orbit/study-sync/react";
import { useMediaStatus, useMutation } from "@orbit/sync-client/react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { fieldFiles, relinkField } from "./field-attachments";

interface Props {
  html: string;
  disabled: boolean;
  busy: (value: boolean) => void;
  change: (html: string) => void;
}

export function FieldRecovery(props: Props) {
  const available = useMediaStatus((media) => media.conflicts > 0);
  const [open, setOpen] = useState(false);
  if (!available) return null;
  const files = open ? fieldFiles(props.html) : [];
  return (
    <div className="grid justify-items-start gap-2 text-sm">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-expanded={open}
        disabled={props.disabled}
        onClick={() => setOpen(!open)}
      >
        Saved versions
      </Button>
      {open && (
        <>
          <p className="text-muted-foreground">
            Choose a copy for this field. Save the note to apply it. Other notes keep their files.
          </p>
          {!files.length && <p>No supported files in this field.</p>}
          {files.map((name) => (
            <section className="grid gap-1 min-w-0" key={name}>
              <strong className="[overflow-wrap:anywhere]">{name}</strong>
              <Suspense fallback={<p role="status">Reading saved versions…</p>}>
                <Versions
                  {...props}
                  name={name}
                  change={(html) => {
                    props.change(html);
                    setOpen(false);
                  }}
                />
              </Suspense>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function Versions({ name, html, disabled, busy, change }: Props & { name: string }) {
  const { page, retry, older, newest } = useAttachmentHistory(
    (before, signal, file) => request("orbitMediaConflictPage", { before, name: file }, signal),
    name,
  );
  const copy = useMutation(async (choice: { cursor: number; digest: string }) => {
    busy(true);
    try {
      const result = await request("copyRetainedAttachment", { ...choice, name });
      change(relinkField(html, name, result.name));
    } finally {
      busy(false);
    }
  });
  if (!page)
    return (
      <Button type="button" variant="outline" onClick={retry}>
        Retry saved versions
      </Button>
    );
  if (!page.entries.length) return <p>No saved versions for this file.</p>;
  return (
    <>
      {page.entries.map(({ cursor, previous, incoming }) => (
        <div key={cursor} className="flex flex-wrap items-center gap-2">
          <span>Change {cursor}</span>
          {(
            [
              ["earlier", previous],
              ["later", incoming],
            ] as const
          ).map(
            ([label, digest]) =>
              digest && (
                <Button
                  key={label}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled || copy.pending}
                  onClick={() => void copy.run({ cursor, digest }).catch(() => undefined)}
                >
                  Use {label} version
                </Button>
              ),
          )}
        </div>
      ))}
      {copy.error !== undefined && (
        <p role="alert">Couldn’t verify this copy. Your field is unchanged.</p>
      )}
      {newest && (
        <Button type="button" variant="outline" onClick={newest}>
          Newest
        </Button>
      )}
      {older && (
        <Button type="button" variant="outline" onClick={older}>
          Older
        </Button>
      )}
    </>
  );
}
