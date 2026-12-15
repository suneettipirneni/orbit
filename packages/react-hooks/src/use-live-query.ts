// The handle is acquired outside this hook so a render retry sees the
// same promise even if React discards its initial component state.
//
//   cold      use(ready) -> Suspense -> retry -> subscribe and read
//   warm      getSnapshot() -----------------> render current view
//   refresh   old view stays visible -> publish -> read new snapshot
//
// Only readiness belongs to Suspense. A failed refresh has a separate
// error subscription so it cannot replace an already usable view with
// a fallback. A selector that returns an object needs a cached reference
// even when React reads twice before committing the subscription.

import { use, useMemo, useSyncExternalStore } from "react";
import {
  mediaView,
  selectSnapshot,
  type Resource,
  type Store,
  type SyncState,
} from "@orbit/sync-client";
import { useSyncClient } from "./sync-provider";

// Memoize per render so concurrent renders never modify each other's selection.
// Repeated getSnapshot calls must return a stable reference even for projections.
function useSelection<T, S>(store: Store<T>, select: (value: T) => S) {
  const read = useMemo(() => selectSnapshot(store, select), [store, select]);
  return useSyncExternalStore(store.subscribe, read, read);
}
const identity = <T>(value: T) => value;
export function useLiveQuery<T>(handle: Resource<T>): T;
export function useLiveQuery<T, S>(handle: Resource<T>, select: (value: T) => S): S;
export function useLiveQuery<T, S>(handle: Resource<T>, select?: (value: T) => S) {
  // Suspend only on the initial local read. A refresh keeps the old view on screen.
  // Navigation history may retain a handle after its page was evicted.
  // Rejoin the current page before reading its promise or subscribing.
  const page = handle.current();
  if (!page.hasValue) use(page.ready);
  return useSelection<T, T | S>(page, select ?? identity);
}

export function useQueryError<T>(handle: Resource<T>) {
  const page = handle.current();
  return useSyncExternalStore(page.subscribe, page.getError, page.getError);
}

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

export function useMediaStatus<S>(select: (status: SyncState) => S) {
  return useSelection(useSyncClient().media, select);
}

/** Refresh a rendered face only when one of its attachments is installed. */
export function useMediaRevision(html: string) {
  const { media } = useSyncClient();
  const view = useMemo(() => mediaView(media, html), [media, html]);
  return useSyncExternalStore(view.subscribe, view.getSnapshot, view.getSnapshot);
}
