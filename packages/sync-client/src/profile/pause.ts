// The collection owner stores one setting per device and profile. A
// client can disappear at any point (tab reload, app restart), so only
// the owner can say whether a new session may start transferring data.
//
//       attach -> subscribe -> read preference --> connect both channels
//                                  |                 |
//                              unreadable        paused or running
//                                  |                 |
//                            retry local read        +-> save -> reread
//
// The gate delays only the transfer loops. A screen can read the cache
// and save a grade while the owner is opening the profile or while this
// setting needs repair. Neither operation requires a response from a peer.

import { store, type Store } from "../store.ts";
import type { SyncClient, SyncAdapter } from "../types.ts";

export interface PauseStorage {
  /** null means this profile has no sync server. Throw on storage failure. */
  read(): Promise<boolean | null>;
  /** Resolve after the choice survives a restart. Never send it to the relay. */
  write(paused: boolean): Promise<void>;
  /** Other views send invalidations only. Reread the authoritative value. */
  subscribe?(refresh: () => void): () => void;
}

type State = "loading" | "unpaired" | "running" | "paused" | "saving" | "error";

export interface ProfilePause extends Store<State> {
  /** Attaches the host adapter to the sync client. */
  connect(client: SyncClient, adapter: SyncAdapter): () => void;
  /** Changes whether synchronization may proceed. */
  setPaused(paused: boolean): Promise<void>;
  /** Repeats the failed operation. */
  retry(): void;
}

/** Bind once per open profile. React's SyncProvider can manage that lifetime. */
export function createProfilePause(storage: PauseStorage): ProfilePause {
  const state = store<State>("loading");
  let session: { refresh(): Promise<void>; hold(): void; close(): void } | undefined;
  let saving: Promise<void> | undefined;

  function connect(client: SyncClient, adapter: SyncAdapter) {
    session?.close();
    state.publish("loading");
    let disconnect: (() => void) | undefined;
    let revision = 0;
    let closed = false;
    // Subscribe before the first read. An older reply may arrive after
    // another tab has paused, or after React has remounted this provider.
    async function refresh() {
      // Some hosts queue a final callback before we detach their listener.
      if (closed) return;
      const attempt = ++revision;
      try {
        if (saving) await saving;
        if (attempt !== revision) return;
        const paused = await storage.read();
        if (attempt !== revision) return;
        if (paused !== null && typeof paused !== "boolean") throw Error("Invalid pause setting.");
        client.setPaused(paused === true);
        disconnect ??= client.connect(adapter);
        state.publish(paused === null ? "unpaired" : paused ? "paused" : "running");
      } catch {
        if (attempt !== revision) return;
        client.setPaused(true);
        state.publish("error");
      }
    }
    const unsubscribe = storage.subscribe?.(refresh);
    const current = {
      refresh,
      hold() {
        ++revision;
        client.setPaused(true);
      },
      close() {
        if (session !== current) return;
        session = undefined;
        closed = true;
        revision++;
        unsubscribe?.();
        disconnect?.();
      },
    };
    session = current;
    void refresh();
    return current.close;
  }

  return {
    subscribe: state.subscribe,
    getSnapshot: state.getSnapshot,
    connect,
    retry() {
      void session?.refresh();
    },
    async setPaused(paused) {
      const current = session;
      if (!current || state.getSnapshot() !== (paused ? "running" : "paused")) return;
      current.hold();
      state.publish("saving");
      // A successful write reply can be older than another tab's choice.
      // A lost reply can also hide a successful write. Reconcile both
      // cases with disk before enabling transfers, even across a remount.
      saving = Promise.resolve().then(() => storage.write(paused));
      try {
        await saving;
      } catch {
        // The write may have committed. Stay suspended until an explicit
        // retry reads the saved value. Never guess that a resume worked.
        if (session === current) state.publish("error");
        return;
      } finally {
        saving = undefined;
      }
      await session?.refresh();
    },
  };
}
