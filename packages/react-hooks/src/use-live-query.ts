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
  if (!handle.hasValue) use(handle.ready);
  return useSelection<T, T | S>(handle, select ?? identity);
}

export function useQueryError<T>(handle: Resource<T>) {
  return useSyncExternalStore(handle.subscribe, handle.getError, handle.getError);
}

export function useSyncStatus<S>(select: (status: SyncState) => S) {
  return useSelection(useSyncClient(), select);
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
