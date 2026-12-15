import type { Commands } from "@orbit/contracts";
import { useMediaStatus, useSyncQuery } from "@orbit/sync-client/react";
import { startTransition, useDeferredValue, useState } from "react";

type Page = Commands["orbitMediaConflictPage"]["output"];
type ReadPage = (before: number | null, signal: AbortSignal) => Promise<Page>;

// Each conflict records two immutable versions at a position in the log.
// The first page moves as conflicts arrive. All pages below an explicit
// position stay fixed, even when another device edits the same filename.
//
//    latest at count 21 -> [21 ... 2] -> before 2 -> [1]
//    latest at count 22 -> [22 ... 3]                [1] stays valid
//
// Defer the count so a live notification does not replace an open list
// with a Suspense fallback. Paging is a transition for the same reason.
// The query cache belongs to the profile, shared by every screen.
export function useAttachmentHistory(read: ReadPage) {
  const count = useDeferredValue(useMediaStatus((media) => media.conflicts));
  const [before, setBefore] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const page = useSyncQuery<Page | null>({
    key: "media:history:" + (before ?? "latest-" + count) + ":" + attempt,
    dependencies: [],
    load: (signal) => read(before, signal),
    initialErrorValue: null,
  });
  const next = page?.next;
  return {
    page,
    retry: () => startTransition(() => setAttempt((value) => value + 1)),
    newest: before === null ? undefined : () => startTransition(() => setBefore(null)),
    older: next == null ? undefined : () => startTransition(() => setBefore(next)),
  };
}
