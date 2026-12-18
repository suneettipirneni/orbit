// Assemble one client per open collection. The cache and local commands
// work before an adapter connects and outlive a disconnect. Only disposal
// invalidates the profile's handles and releases its subscribers.
//
//    local save -> invalidate readers -> wake the current connection
//    peer apply -> invalidate readers                         (no echo)

import type { RowBatch } from "./queries/types.ts";
import type { LiveQuery, SyncClient, SyncState } from "./types.ts";
import type { ConflictHost } from "./conflicts/types.ts";
import { createInbox } from "./conflicts/inbox.ts";
import { localOnlyState } from "./session/local-progress.ts";
import { createConnection } from "./session/connection.ts";
import { createCache } from "./queries/cache.ts";
import { trackUploads, type ReadUploadStatus } from "./commands/upload.ts";
import { createMutations } from "./commands/mutations.ts";
import { createPendingNotice } from "./session/pending-notice.ts";
import { store } from "./store.ts";

/** Create a framework-independent client. Pass its bound methods directly to views. */
export function createSyncClient({
  capacity = 128,
  subscribeTables,
  conflicts,
  uploadStatus,
  paused: initiallyPaused = false,
}: {
  capacity?: number;
  /** A profile's local commit feed outlives network connections. Use this
   * with names alone or include ordered before/after images when available. */
  subscribeTables?: (changed: (names: readonly string[], rows?: RowBatch) => void) => () => void;
  conflicts?: ConflictHost;
  uploadStatus?: ReadUploadStatus;
  paused?: boolean;
} = {}): SyncClient {
  const cache = createCache(capacity);
  const status = store<SyncState>(localOnlyState);
  // Media has independent backpressure, retries, and subscribers. A stalled
  // transfer must never delay an edit or notify every collection consumer.
  const media = store(status.getSnapshot());
  // Keep intent with the profile, outside the replaceable connection.
  // An app can also construct the client paused before attaching an
  // adapter, for example while restoring a local setting from disk.
  const paused = store(initiallyPaused);
  const uploads = trackUploads(status, uploadStatus);
  const notice = createPendingNotice(status, paused);
  const connection = createConnection({ status, media, paused, invalidate: cache.invalidate });
  const detachTables = subscribeTables?.(cache.invalidate);
  let disposed = false;
  function check() {
    if (disposed) throw Error("The sync client is closed.");
  }

  const submit = createMutations(
    (keys) => {
      cache.invalidate(keys);
      connection.wake();
    },
    () => disposed,
  );

  function preload<T>(query: LiveQuery<T>) {
    check();
    return cache.preload(query);
  }
  return {
    pendingNotice: notice.view,
    whenUploaded: uploads.whenUploaded,
    paused: { subscribe: paused.subscribe, getSnapshot: paused.getSnapshot },
    setPaused(value) {
      check();
      paused.publish(value);
    },
    conflicts: createInbox(conflicts, submit, status, check),
    media: { subscribe: media.subscribe, getSnapshot: media.getSnapshot },
    preload,
    mutate(command, input, options) {
      check();
      return submit(command, input, options);
    },
    invalidate: cache.invalidate,
    async read(query) {
      const entry = preload(query);
      if (entry.hasValue) return entry.getSnapshot();
      // A one-shot read is a real consumer too. Another navigation can
      // evict this key while the caller is waiting on local storage.
      const detach = entry.subscribe(() => {});
      try {
        await entry.ready;
        return entry.getSnapshot();
      } finally {
        detach();
      }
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
      return connection.connect(adapter);
    },
    disconnect: connection.disconnect,
    syncNow: connection.retry,
    setActive: connection.setActive,
    dispose() {
      if (disposed) return;
      disposed = true;
      detachTables?.();
      connection.disconnect();
      cache.clear();
      uploads.dispose();
      notice.dispose();
      paused.clear();
      status.clear();
      media.clear();
    },
  };
}
