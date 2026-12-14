// A key answers "which exact value?" and dependencies answer "which
// commits might change it?". For example, two filtered deck lists need
// distinct keys, but both can depend on the same collection change.
//
//   collection --> all decks
//             \-> due decks <---- review
//   invalidate(["collection", "review"]) runs each local loader once.
//
// The Map's insertion order doubles as recency order. Move hits to the
// tail. Evicting an observed or pending handle would split one key into
// two independent views, so temporary overflow is safer than a hard cap.

import type { LiveQuery } from "./types.ts";
import { resource, type CachedResource } from "./resource.ts";

// The index only needs lifecycle operations, independent of the
// resource's result and its type-specific optimistic edits.
type Entry = Pick<
  CachedResource<unknown>,
  "key" | "active" | "hasValue" | "dependencies" | "dispose" | "invalidate"
>;

export function createCache(capacity: number) {
  const cache = new Map<string, Entry>();
  const index = new Map<string, Set<Entry>>();
  function forget(entry: Entry) {
    cache.delete(entry.key);
    for (const key of entry.dependencies) {
      const group = index.get(key);
      if (!group) continue;
      group.delete(entry);
      if (!group.size) index.delete(key);
    }
    entry.dispose();
  }
  function preload<T>(query: LiveQuery<T>): CachedResource<T> {
    const prior = cache.get(query.key);
    if (prior) {
      cache.delete(query.key);
      cache.set(query.key, prior);
      // All readers of the same key must share the query result type.
      // This is the only point that recovers it from the mixed cache.
      return prior as CachedResource<T>;
    }
    for (const entry of cache.values()) {
      if (cache.size < capacity) break;
      if (!entry.active) forget(entry);
    }
    const handle = resource(query);
    cache.set(query.key, handle);
    for (const key of handle.dependencies) {
      let group = index.get(key);
      if (!group) {
        group = new Set();
        index.set(key, group);
      }
      group.add(handle);
    }
    return handle;
  }
  function invalidate(keys: readonly string[]) {
    const entries = new Set<Entry>();
    for (const key of keys) for (const entry of index.get(key) ?? []) entries.add(entry);
    // Speculative entries may have no error boundary. The resource retains
    // its error for the next reader and the caller never waits for a reload.
    for (const entry of entries) void entry.invalidate().catch(() => {});
  }

  return {
    preload,
    invalidate,
    retry<T>(query: LiveQuery<T>) {
      const old = cache.get(query.key);
      if (old && !old.hasValue) forget(old);
      const handle = preload(query);
      return handle.hasValue ? handle.refresh() : handle.ready;
    },
    clear() {
      for (const entry of cache.values()) forget(entry);
    },
  };
}
