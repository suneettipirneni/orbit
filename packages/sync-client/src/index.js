import { createInbox } from "./conflicts.js";
export { describeRating, describeConflict } from "./conflicts.js";
import { startSession } from "./session.js";
import { createCache } from "./cache.js";
import { createMutations } from "./mutations.js";
import { createPendingNotice } from "./pending-notice.js";
import { store } from "./store.js";
export { selectSnapshot } from "./store.js";
export { describeSyncUpdate } from "./pending-notice.js";
export { createRelayAdapter } from "./relay.js";
export { describeInitialMedia, mediaKeys, mediaView } from "./media.js";

// A client belongs to exactly one collection generation. All methods are
// bound closures, so a vanilla JS caller can pass them directly to a view.
export function createSyncClient({ capacity = 128, conflicts } = {}) {
  const cache = createCache(capacity);
  const status = store(
    Object.freeze({ cursor: 0, pending: 0, conflicts: 0, offline: false, lastSync: 0 }),
  );
  // Media has independent backpressure, retries, and subscribers. A stalled
  // transfer must never delay an edit or notify every collection consumer.
  const media = store(status.getSnapshot());
  const notice = createPendingNotice(status);
  let transfers;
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
    transfers?.close();
    transfers = undefined;
    session = undefined;
  }
  return {
    pendingNotice: notice.view,
    conflicts: createInbox(conflicts, submit, status, check),
    media: { subscribe: media.subscribe, getSnapshot: media.getSnapshot },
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
      if (adapter.media) transfers = startSession(media, cache.invalidate, adapter.media, "media");
      return () => {
        if (session === current) disconnect();
      };
    },
    disconnect,
    syncNow() {
      session?.retry();
      transfers?.retry();
    },
    setActive(active) {
      session?.setActive(active);
      transfers?.setActive(active);
    },
    dispose() {
      disposed = true;
      disconnect();
      cache.clear();
      notice.dispose();
      status.clear();
      media.clear();
    },
  };
}
