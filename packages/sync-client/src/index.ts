// Start here if this is your first sync engine. Each device keeps its own
// copy of the collection (a replica). Reading a card means reading that
// copy. The server (the relay) puts changes from all devices into one
// numbered list (the log). A cursor is the last list position this device
// has finished applying. A checkpoint is a fingerprint of the IDs up
// to that position. The server checks it before sending the next page.
// If it lost last night's changes during a restore, pause here.
//
// Follow one tap on Good while the phone has no connection.
//
//   1. The app can show the next card immediately. A temporary prediction
//      about the result is called an optimistic update.
//   2. The local database saves the schedule, history and encrypted change
//      together. Its queue of changes to send is called the outbox.
//   3. The phone reconnects and submits that change. Suppose the server
//      accepts it at position 42. The Mac reads 42 and updates its copy.
//   4. The phone reads 42 too. Seeing its own change again is an echo.
//      It can now retire that queued change without grading twice.
//
// If both devices already graded the same turn, the server can instead
// mark one answer as a conflict. Keep the alternative for comparison.
// A successful local save means the answer survived on this device.
// It cannot promise which answer the server will accept.
//
// The general path for commands that opt into optimistic updates is
//
//   input --> optimistic layer ---------------------> current view
//     |                                                   ^
//     +-----> local command --> receipt --> base + layers -+
//                   |                            ^
//                   v                            |
//              durable outbox --> relay --> ordered replay
//
// Read commands/mutations.ts for the part before the local result (the receipt),
// queries/resource.ts for how the view is drawn, and session/channel.ts for how a saved
// edit reaches the relay. The host owns the database. The TypeScript
// client coordinates these pieces without needing a React component.
//
// Use one client per open collection. Disconnecting is reversible and keeps
// reads warm. Dispose on profile replacement so even identical query keys
// cannot give the next profile a previous user's cached data.

import type { LiveQuery, SyncClient, SyncState } from "./types.ts";
import type { ConflictHost } from "./conflicts/types.ts";
import { createInbox } from "./conflicts/inbox.ts";
import { localOnlyState } from "./session/local-progress.ts";
import { startSession } from "./session/channel.ts";
import { createCache } from "./queries/cache.ts";
import { createMutations } from "./commands/mutations.ts";
import { createPendingNotice } from "./session/pending-notice.ts";
import { store } from "./store.ts";

export type * from "./types.ts";
export type * from "./relay/types.ts";
export type * from "./conflicts/types.ts";
export { describeRating, describeConflict, describeRetainedAnswers } from "./conflicts/inbox.ts";
export { submitCommand, submitCommand as submitGrade } from "./commands/receipt.ts";
export { selectSnapshot } from "./store.ts";
export { describeSyncUpdate, syncRecovery } from "./session/recovery.ts";
export { InvalidSyncPacket } from "./relay/delta.ts";
export {
  syncDiagnostics,
  type QueueSample,
  type StreamSample,
  type DeviceSample,
  type RelaySample,
} from "./diagnostics.ts";
export { createProfileAdapter, type ProfileChannel } from "./profile/adapter.ts";
export { createRelayAdapter } from "./relay/exchange.ts";
export { describeInitialMedia, describeMediaRecovery, mediaView } from "./media/status.ts";
export { mediaKeys, reviewMediaNames } from "./media/review.ts";

/** Create a framework-independent client. Pass its bound methods directly to views. */
export function createSyncClient({
  capacity = 128,
  conflicts,
  paused: initiallyPaused = false,
}: { capacity?: number; conflicts?: ConflictHost; paused?: boolean } = {}): SyncClient {
  const cache = createCache(capacity);
  const status = store<SyncState>(localOnlyState);
  // Media has independent backpressure, retries, and subscribers. A stalled
  // transfer must never delay an edit or notify every collection consumer.
  const media = store(status.getSnapshot());
  // Keep intent with the profile, outside the replaceable connection.
  // An app can also construct the client paused before attaching an
  // adapter, for example while restoring a local setting from disk.
  const paused = store(initiallyPaused);
  const notice = createPendingNotice(status, paused);
  let foreground = true;
  let transfers: ReturnType<typeof startSession> | undefined;
  let session: ReturnType<typeof startSession> | undefined;
  let disposed = false;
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

  function preload<T>(query: LiveQuery<T>) {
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
      disconnect();
      const current = startSession(status, cache.invalidate, adapter, paused, foreground);
      session = current;
      if (adapter.media)
        transfers = startSession(
          media,
          cache.invalidate,
          adapter.media,
          paused,
          foreground,
          "media",
        );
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
      foreground = active;
      session?.setActive(active);
      transfers?.setActive(active);
    },
    dispose() {
      disposed = true;
      disconnect();
      cache.clear();
      notice.dispose();
      paused.clear();
      status.clear();
      media.clear();
    },
  };
}
