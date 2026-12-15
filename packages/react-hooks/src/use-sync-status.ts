// Status is always readable, even before the first local query finishes.
// Subscribe separately so a pending-count update cannot suspend a card
// or force every consumer of the provider to render again.
import { useSyncExternalStore } from "react";
import type { SyncState } from "@orbit/sync-client";
import { useSyncClient } from "./sync-provider";
import { useSelection } from "./use-selection";

export function useSyncStatus<S>(select: (status: SyncState) => S) {
  return useSelection(useSyncClient(), select);
}

/** Observe the profile's explicit pause without subscribing to every sync page. */
export function useSyncPaused() {
  const { paused } = useSyncClient();
  return useSyncExternalStore(paused.subscribe, paused.getSnapshot, paused.getSnapshot);
}

/** A shared outbox deadline survives view changes and leaves fast saves silent. */
export function usePendingNotice() {
  const notice = useSyncClient().pendingNotice;
  return useSyncExternalStore(notice.subscribe, notice.getSnapshot, notice.getSnapshot);
}
