// A key answers "which exact value?" and dependencies answer "which
// commits might change it?". For example, two filtered deck lists need
// distinct keys, but both can depend on the same collection change.
//
//   collection --> all decks
//             \-> due decks <---- review
//   invalidate(["collection", "review"]) runs each local loader once.
//
// Imagine the search box starts three local reads, then the user stops
// typing. With room for two recent pages, only the first should expire.
//
//   request order      A       AB      ABC
//   recent pages               AB      ABC
//   finish order       ABC     AB      A    <- release A here
//
// A slow result must not evict a newer search. A screen with a subscriber,
// pending read or optimistic update still needs its handle even after
// leaving the recent set. Recheck it as soon as the last user lets go.
// Waiting for another call to preload would keep the entire burst alive.

import type { LiveQuery, RowBatch } from "./types.ts";
import { resource, type CachedResource } from "./resource.ts";

// The index only needs lifecycle operations, independent of the
// resource's result and its type-specific optimistic edits.
type Entry = Pick<
  CachedResource<unknown>,
  | "key"
  | "active"
  | "refreshWhenInactive"
  | "loading"
  | "hasValue"
  | "dependencies"
  | "dispose"
  | "invalidate"
  | "commitRows"
>;

export function createCache(capacity: number) {
  if (!Number.isSafeInteger(capacity) || capacity < 1)
    throw new RangeError("Query capacity must be a positive integer.");
  let closed = false;
  const cache = new Map<string, Entry>();
  const recent = new Set<Entry>();
  const index = new Map<string, Set<Entry>>();
  function forget(entry: Entry) {
    recent.delete(entry);
    cache.delete(entry.key);
    for (const key of entry.dependencies) {
      const group = index.get(key);
      if (!group) continue;
      group.delete(entry);
      if (!group.size) index.delete(key);
    }
    entry.dispose();
  }
  // Set iteration follows insertion order. Removing and adding a hit
  // puts it at the newest end without scanning active reads on a miss.
  function touch(entry: Entry) {
    recent.delete(entry);
    recent.add(entry);
    if (recent.size <= capacity) return;
    const oldest = recent.values().next().value!;
    recent.delete(oldest);
    if (!oldest.active) forget(oldest);
  }

  function released(entry: Entry) {
    if (recent.has(entry) || entry.active) return;
    // A React effect may tear down and immediately reattach a listener.
    // Give that pair one turn. Also check identity in case retry replaced
    // a failed read with another handle for the same key in the meantime.
    queueMicrotask(() => {
      if (cache.get(entry.key) === entry && !recent.has(entry) && !entry.active) forget(entry);
    });
  }

  function preload<T>(query: LiveQuery<T>): CachedResource<T> {
    if (closed) throw Error("The sync client is closed.");
    const prior = cache.get(query.key);
    if (prior) {
      touch(prior);
      // All readers of the same key must share the query result type.
      // This is the only point that recovers it from the mixed cache.
      return prior as CachedResource<T>;
    }
    const handle: CachedResource<T> = resource(
      query,
      () => released(handle),
      // Returning to an evicted route must join the current reader for
      // that key. Never reopen a disposed profile through an old route.
      () => (cache.get(query.key) === handle ? handle : preload(query)),
    );
    cache.set(query.key, handle);
    for (const key of handle.dependencies) {
      let group = index.get(key);
      if (!group) {
        group = new Set();
        index.set(key, group);
      }
      group.add(handle);
    }
    // Register dependencies before the loader can signal a change.
    // A speculative preload may never acquire a reader.
    try {
      handle.observe();
    } catch (error) {
      forget(handle);
      throw error;
    }
    void handle.refresh().catch(() => {});
    touch(handle);
    return handle;
  }
  function invalidate(keys: readonly string[], rows?: RowBatch) {
    const entries = new Set<Entry>();
    for (const key of keys) for (const entry of index.get(key) ?? []) entries.add(entry);
    for (const entry of entries) {
      // Aborting an earlier entry runs its cleanup callbacks immediately.
      // They may already have replaced this key with a fresh local read.
      if (cache.get(entry.key) !== entry) continue;

      // A closed menu can skip every page of a long catch-up. Remove it
      // from the dependency index on the first change so reopening cannot
      // briefly show a stale result. Active readers still share one reload.
      if (!entry.refreshWhenInactive && !entry.active) forget(entry);
      else if (rows) entry.commitRows(keys, rows);
      else void entry.invalidate().catch(() => {});
    }
  }

  return {
    preload,
    invalidate,
    retry<T>(query: LiveQuery<T>) {
      const old = cache.get(query.key);
      // No value can mean either "still loading" or "first read failed".
      // Replacing a live read aborts the promise held by Suspense and by
      // callers of read(). Only a settled cold failure needs a new handle.
      //
      //   pending          -> join the current read, even on repeated Retry
      //   failed and empty -> replace the rejected readiness promise
      //   already visible  -> refresh in place, keeping the old data
      if (old && !old.hasValue && !old.loading) forget(old);
      return preload(query).refresh();
    },
    clear() {
      closed = true;
      for (const entry of cache.values()) forget(entry);
    },
  };
}
