// The timer belongs to the client so navigating between screens cannot
// restart the grace period. Set it once when a backlog starts. Resetting
// it after every review could hide an outage throughout a long session.
// Once visible, keep showing progress even as the count drops below the
// burst threshold. When a user needs to act, show only the more specific
// recovery message. A second “Offline” warning would suggest waiting for
// a connection could fix missing server history.

import { syncRecovery } from "./recovery.ts";
import { store } from "../store.ts";

import type { Store } from "../store.ts";
import type { SyncState } from "./types.ts";

// One deadline per continuous backlog, shared across views. A burst can
// surface immediately. Keep the count visible until the last ordered echo.
const delay = 10000;
const burst = 10;
export function createPendingNotice(status: Store<SyncState>, paused: Store<boolean>) {
  const notice = store("");
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    clearTimeout(timer);
    timer = undefined;
  }
  function show() {
    stop();
    const state = status.getSnapshot();
    const { pending, offline } = state;
    if (!pending || syncRecovery(state)) return notice.publish("");
    const count = pending === 1 ? "One change" : pending.toLocaleString() + " changes";
    const label = paused.getSnapshot() ? "Sync paused" : offline ? "Offline" : "Syncing";
    notice.publish(label + " · " + count + " saved on this device");
  }
  function update() {
    const state = status.getSnapshot();
    if (
      paused.getSnapshot() ||
      !state.pending ||
      syncRecovery(state) ||
      state.pending >= burst ||
      notice.getSnapshot()
    )
      show();
    else timer ??= setTimeout(show, delay);
  }
  const detach = status.subscribe(update);
  const detachPause = paused.subscribe(update);
  return {
    view: { subscribe: notice.subscribe, getSnapshot: notice.getSnapshot },
    dispose() {
      detachPause();
      detach();
      stop();
      notice.clear();
    },
  };
}
