// Attachment transfers are independent of card progress. A reviewer
// can subscribe to one rendered face while a settings screen watches
// the entire journal.
import { useMemo, useSyncExternalStore } from "react";
import { mediaView, type SyncState } from "@orbit/sync-client";
import { useSyncClient } from "./sync-provider";
import { useSelection } from "./use-selection";

export function useMediaStatus<S>(select: (status: SyncState) => S) {
  return useSelection(useSyncClient().media, select);
}

/** Refresh a rendered face only when one of its attachments is installed. */
export function useMediaRevision(html: string) {
  const { media } = useSyncClient();
  const view = useMemo(() => mediaView(media, html), [media, html]);
  return useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot);
}
