// The handle is acquired outside this hook so a render retry sees the
// same promise even if React discards its initial component state.
//
//   cold      use(ready) -> Suspense -> retry -> subscribe and read
//   warm      use(fulfilled) -> getSnapshot() -----------------> render current view
//   refresh   old view stays visible -> publish -> read new snapshot
//
// Only readiness belongs to Suspense. A failed refresh has a separate
// error subscription so it cannot replace an already usable view with
// a fallback. A selector that returns an object needs a cached reference
// even when React reads twice before committing the subscription.

import { use, useSyncExternalStore } from "react";
import type { Resource } from "../index.ts";
import { useSelection } from "./use-selection.ts";

// React pairs each use(promise) with the same promise on its retry.
// Skipping use after a cold read shifts every following query one slot.
// Conversely, handing React a preloaded native Promise for the first time
// would suspend for a microtask even though its snapshot is already here.
//
//   first seen cold  -> use(page.ready) -> retry with page.ready
//   first seen warm  -> use(fulfilled)  -> synchronous on every render
//
// This signal carries no data. The external store below is always the
// source of truth. Weak keys let evicted pages release their promises.
const fulfilled = Object.assign(Promise.resolve(), {
  status: "fulfilled" as const,
  value: undefined,
});
const observed = new WeakSet<Promise<void>>();

function readiness<T>(page: Resource<T>) {
  const { ready } = page;
  if (observed.has(ready)) return ready;
  if (page.hasValue) return fulfilled;
  observed.add(ready);
  // A later invalidation can recover the same resource after a failed
  // initial read. Never replay that rejection over a usable snapshot.
  void ready.catch(() => observed.delete(ready));
  return ready;
}

const identity = <T>(value: T) => value;
export function useLiveQuery<T>(handle: Resource<T>): T;
export function useLiveQuery<T, S>(handle: Resource<T>, select: (value: T) => S): S;
export function useLiveQuery<T, S>(handle: Resource<T>, select?: (value: T) => S) {
  // Suspend only on the initial local read. A refresh keeps the old view on screen.
  // Navigation history may retain a handle after its page was evicted.
  // Rejoin the current page before reading its promise or subscribing.
  const page = handle.current();
  use(readiness(page));
  return useSelection<T, T | S>(page, select ?? identity);
}

export function useQueryError<T>(handle: Resource<T>) {
  const page = handle.current();
  return useSyncExternalStore(page.subscribe, page.getError, page.getError);
}
