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

import { use, useSyncExternalStore } from "react";
import type { Resource } from "@orbit/sync-client";
import { useSelection } from "./use-selection";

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
