// One profile may replace its adapter several times without losing its
// warm cache. A connection owns just the two transfer loops. Give each
// attachment of an adapter its own identity so stale effect cleanup in
// React Strict Mode cannot disconnect a more recent session.
//
//   connect A -> connect B -> release A -> release B
//                close A      no effect    close B
//
// A collection edit wakes the collection channel only. A foreground
// change or an explicit retry applies to both independent channels.

import type { Store, WritableStore } from "../store.ts";
import type { SyncAdapter, SyncState } from "./types.ts";
import { startSession } from "./channel.ts";

interface ConnectionOptions {
  /** Current progress or outcome. */
  status: WritableStore<SyncState>;
  /** Media resources associated with the collection. */
  media: WritableStore<SyncState>;
  /** Whether automatic activity is paused. */
  paused: Store<boolean>;
  /** Marks dependent queries for refresh. */
  invalidate(keys: readonly string[]): void;
}

export function createConnection({ status, media, paused, invalidate }: ConnectionOptions) {
  let foreground = true;
  let collection: ReturnType<typeof startSession> | undefined;
  let attachments: ReturnType<typeof startSession> | undefined;

  function disconnect() {
    collection?.close();
    attachments?.close();
    collection = attachments = undefined;
  }

  function connect(adapter: SyncAdapter) {
    disconnect();
    const shared = { invalidate, userPause: paused, active: foreground };
    const current = startSession({ ...shared, scope: "collection", status, adapter });
    collection = current;
    try {
      if (adapter.media) {
        attachments = startSession({
          ...shared,
          scope: "media",
          status: media,
          adapter: adapter.media,
        });
      }
    } catch (error) {
      // A failed media subscription must not strand an uploader that the
      // caller has no way to detach because connect never returned.
      disconnect();
      throw error;
    }
    return () => {
      if (collection === current) disconnect();
    };
  }

  return {
    connect,
    disconnect,
    wake() {
      collection?.wake();
    },
    retry() {
      collection?.retry();
      attachments?.retry();
    },
    setActive(active: boolean) {
      foreground = active;
      collection?.setActive(active);
      attachments?.setActive(active);
    },
  };
}
