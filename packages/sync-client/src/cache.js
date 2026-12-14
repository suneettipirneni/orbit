import { resource } from "./resource.js";

// Keys identify reads within a single collection. The reverse index lets us
// refresh just the queries affected by a commit. Capacity is a soft limit
// while the oldest entries are observed, loading, or have pending edits.
export function createCache(capacity) {
  const cache = new Map();
  const index = new Map();
  function forget(entry) {
    cache.delete(entry.key);
    for (const key of entry.dependencies) {
      const group = index.get(key);
      group.delete(entry);
      if (!group.size) index.delete(key);
    }
    entry.dispose();
  }
  function preload(query) {
    const prior = cache.get(query.key);
    if (prior) {
      cache.delete(query.key);
      cache.set(query.key, prior);
      return prior;
    }
    for (const entry of cache.values()) {
      if (cache.size < capacity) break;
      if (!entry.active) forget(entry);
    }
    const handle = resource(query);
    cache.set(query.key, handle);
    for (const key of handle.dependencies) {
      if (!index.has(key)) index.set(key, new Set());
      index.get(key).add(handle);
    }
    return handle;
  }
  function invalidate(keys) {
    const entries = new Set();
    for (const key of keys) for (const entry of index.get(key) ?? []) entries.add(entry);
    // Speculative entries may have no error boundary. The resource retains
    // its error for the next reader and the caller never waits for a reload.
    for (const entry of entries) void entry.invalidate().catch(() => {});
  }

  return {
    preload,
    invalidate,
    retry(query) {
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
