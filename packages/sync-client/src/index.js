import { startSession } from "./session.js";
import { createCache } from "./cache.js";
import { createMutations } from "./mutations.js";
import { store } from "./store.js";
export { selectSnapshot } from "./store.js";
export { createRelayAdapter } from "./relay.js";

// A client belongs to exactly one collection generation. All methods are
// bound closures, so a vanilla JS caller can pass them directly to a view.
export function createSyncClient({ capacity = 128 } = {}) {
  const cache = createCache(capacity);
  const status = store(
    Object.freeze({ cursor: 0, pending: 0, conflicts: 0, offline: false, lastSync: 0 }),
  );
  let session,
    disposed = false;
  function check() {
    if (disposed) throw Error("The sync client is closed.");
  }

  const submit = createMutations(
    (keys) => {
      cache.invalidate(keys);
      session?.wake();
    },
    () => disposed,
  );

  function preload(query) {
    check();
    return cache.preload(query);
  }
  function disconnect() {
    session?.close();
    session = undefined;
  }
  return {
    preload,
    mutate(...args) {
      check();
      return submit(...args);
    },
    invalidate: cache.invalidate,
    async read(query) {
      const entry = preload(query);
      if (!entry.hasValue) await entry.ready;
      return entry.getSnapshot();
    },
    prefetch(query) {
      preload(query);
    },
    retry(query) {
      check();
      return cache.retry(query);
    },
    subscribe: status.subscribe,
    getSnapshot: status.getSnapshot,
    connect(adapter) {
      check();
      disconnect();
      const current = startSession(status, cache.invalidate, adapter);
      session = current;
      return () => {
        if (session === current) disconnect();
      };
    },
    disconnect,
    syncNow() {
      session?.wake();
    },
    setActive(active) {
      session?.setActive(active);
    },
    dispose() {
      disposed = true;
      disconnect();
      cache.clear();
      status.clear();
    },
  };
}
