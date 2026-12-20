import { Suspense } from "react";
import { useMediaStatus, useMutation } from "@orbit/sync-client/react";
import { attachmentVersions, useAttachmentHistory } from "@orbit/study-sync/react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { request, retainedAttachment } from "../../lib/api";

export function AttachmentHistory() {
  const count = useMediaStatus((media) => media.conflicts);
  if (!count) return null;
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        Saved attachment versions ({count})
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Saved attachment versions</DialogTitle>
          <DialogDescription>
            Two devices changed the same file. Download a copy without changing any cards. Later
            edits may have changed the file again.
          </DialogDescription>
        </DialogHeader>
        <Suspense fallback={<p role="status">Reading saved versions…</p>}>
          <HistoryPage />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}

export function HistoryPage() {
  const { page, retry, newest, older } = useAttachmentHistory((before, signal) =>
    request("orbitMediaConflictPage", { before }, signal),
  );
  if (!page)
    return (
      <p role="alert">
        Couldn’t read saved versions.{" "}
        <Button variant="outline" action={retry}>
          Retry
        </Button>
      </p>
    );
  return (
    <>
      {page.entries.map((entry) => (
        <section key={entry.cursor} className="grid min-w-0 gap-2 border-t pt-3 text-sm">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{entry.name}</h3>
          <p className="text-muted-foreground">Change {entry.cursor}</p>
          {attachmentVersions(entry).map(({ label, digest }) => (
            <Version
              key={label}
              cursor={entry.cursor}
              name={entry.name}
              label={label}
              digest={digest}
            />
          ))}
        </section>
      ))}
      <div className="flex gap-2">
        {newest && (
          <Button variant="outline" action={newest}>
            Newest
          </Button>
        )}
        {older && (
          <Button variant="outline" action={older}>
            Older
          </Button>
        )}
      </div>
    </>
  );
}

interface VersionProps {
  /** Position used to resume the version. */
  cursor: number;
  /** Name identifying this version. */
  name: string;
  /** Human-readable text identifying this control. */
  label: string;
  /** Content fingerprint used to detect changes. */
  digest: string | null;
}

export function Version({ cursor, name, label, digest }: VersionProps) {
  const save = useMutation(async (hash: string) => {
    const blob = await retainedAttachment(cursor, hash);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    // Names come from other devices. Use a safe download name even if a
    // package supplied a misleading extension or text direction controls.
    const extension =
      /\.(png|jpe?g|gif|webp|avif|mp3|ogg|wav|m4a|mp4|webm)$/i.exec(name)?.[1] ?? "bin";
    link.download = "attachment-" + cursor + "-" + label.toLowerCase() + "." + extension;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  });
  if (!digest) return <p>{label} version · Deleted</p>;
  return (
    <div>
      <Button
        variant="outline"
        size="sm"
        disabled={save.pending}
        action={() => save.run(digest).catch(() => undefined)}
      >
        {save.pending ? "Preparing copy…" : "Download " + label.toLowerCase() + " version"}
      </Button>
      {save.error !== undefined && (
        <p role="alert">Couldn’t verify this copy. Try another device.</p>
      )}
    </div>
  );
}
