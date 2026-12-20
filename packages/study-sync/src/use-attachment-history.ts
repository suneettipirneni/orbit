import type { Commands } from "@orbit/contracts";
import { useMediaStatus, useSyncQuery } from "@orbit/sync-client/react";
import { startTransition, useDeferredValue, useState } from "react";

type Page = Commands["orbitMediaConflictPage"]["output"];
type ReadPage = (before: number | null, signal: AbortSignal, name?: string) => Promise<Page>;

// History shows deletions explicitly. Editors can only restore versions
// that still have a digest. Keep the ordering and labels consistent in both.
export function attachmentVersions({ previous, incoming }: Page["entries"][number]) {
  return [
    { label: "Earlier", digest: previous },
    { label: "Later", digest: incoming },
  ] as const;
}

// Each conflict records two immutable versions at a position in the log.
// New log entries only move the first page. A late private download can
// also fill a gap on an older field page without moving the log at all.
//
//    latest at count 21 -> [21 ... 2] -> before 2 -> [1]
//    latest at count 22 -> [22 ... 3]                [1] stays valid
//
// Defer the count so a live notification does not replace an open list
// with a Suspense fallback. Paging is a transition for the same reason.
// The query cache belongs to the profile, shared by every screen.
export function useAttachmentHistory(read: ReadPage, name?: string) {
  // Ordinary deletions advance the media cursor without increasing the
  // conflict count. Only a field's history includes those saved copies.
  const count = useDeferredValue(
    useMediaStatus((media) => (name === undefined ? media.conflicts : media.cursor)),
  );
  // A filename changes the meaning of a cursor. Never start a newly
  // selected file halfway through the previous file's history.
  const [position, setPosition] = useState<{ name?: string; before: number }>();
  const before = position && position.name === name ? position.before : null;
  const [attempt, setAttempt] = useState(0);
  const page = useSyncQuery<Page | null>({
    key: "media:history:" + JSON.stringify([name, before ?? "latest-" + count, attempt]),
    // An ordered deletion can arrive before the original recording.
    // When verification finishes the native journal publishes this key.
    // Refresh even a cached older page, keeping the previous result
    // visible while the local read runs. The global inbox only contains
    // conflicts and never includes these ordinary deletions.
    dependencies: name === undefined ? [] : ["media-history:" + name],
    load: async (signal) => {
      const page = await read(before, signal, name);
      if (name !== undefined && page.entries.some((entry) => entry.name !== name))
        throw Error("The collection did not isolate this attachment.");
      return page;
    },
    initialErrorValue: null,
  });
  const next = page?.next;
  return {
    page,
    retry: () => startTransition(() => setAttempt((value) => value + 1)),
    newest: before === null ? undefined : () => startTransition(() => setPosition(undefined)),
    older:
      next == null ? undefined : () => startTransition(() => setPosition({ name, before: next })),
  };
}
