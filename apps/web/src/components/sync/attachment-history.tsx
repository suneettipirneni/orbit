import { Suspense, useState } from "react";
import { useMediaStatus, useMutation, useSyncQuery } from "@orbit/sync-client/react";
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
          <HistoryPage count={count} />
        </Suspense>
      </DialogContent>
    </Dialog>
  );
}

function HistoryPage({ count }: { count: number }) {
  const [before, setBefore] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  // A conflict can arrive while an older page is open. Its cursor cannot
  // change the records below our boundary. Only refresh the newest page.
  const page = useSyncQuery({
    key: "media:history:" + (before ?? "latest-" + count) + ":" + attempt,
    dependencies: [],
    load: (signal) => request("orbitMediaConflictPage", { before }, signal),
    initialErrorValue: null,
  });
  if (!page)
    return (
      <p role="alert">
        Couldn’t read saved versions.{" "}
        <Button variant="outline" action={() => setAttempt(attempt + 1)}>
          Retry
        </Button>
      </p>
    );
  return (
    <>
      {page.entries.map(({ cursor, name, previous, incoming }) => (
        <section key={cursor} className="grid min-w-0 gap-2 border-t pt-3 text-sm">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{name}</h3>
          <p className="text-muted-foreground">Change {cursor}</p>
          <Version cursor={cursor} name={name} label="Earlier" digest={previous} />
          <Version cursor={cursor} name={name} label="Later" digest={incoming} />
        </section>
      ))}
      <div className="flex gap-2">
        {before !== null && (
          <Button variant="outline" action={() => setBefore(null)}>
            Newest
          </Button>
        )}
        {page.next !== null && (
          <Button variant="outline" action={() => setBefore(page.next)}>
            Older
          </Button>
        )}
      </div>
    </>
  );
}

function Version({
  cursor,
  name,
  label,
  digest,
}: {
  cursor: number;
  name: string;
  label: string;
  digest: string | null;
}) {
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
