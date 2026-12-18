import { Suspense } from "react";
import {
  useFieldRecovery,
  useFieldVersions,
  type RecoveryField,
  type RecoveryHost,
} from "@orbit/study-sync/react";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";

const host: RecoveryHost = {
  read: (before, signal, name) => request("orbitMediaConflictPage", { before, name }, signal),
  copy: async (choice) => (await request("copyRetainedAttachment", choice)).name,
};

export function FieldRecovery(props: RecoveryField) {
  const { available, open, setOpen, files, error } = useFieldRecovery(props.html);
  if (!available) return null;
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
          {error !== undefined ? (
            <p role="alert">Couldn’t read this field. Reopen saved versions to retry.</p>
          ) : !files ? (
            <p role="status">Reading field…</p>
          ) : (
            !files.length && <p>No supported files in this field.</p>
          )}
          {files?.map((name) => (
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

function Versions(props: RecoveryField & { name: string }) {
  const { page, retry, older, newest, copy } = useFieldVersions(host, props, props.name);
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
                  disabled={props.disabled || copy.pending}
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
