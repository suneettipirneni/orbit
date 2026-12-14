// The timer belongs to the client so navigating between screens cannot
// restart the grace period. Set it once when a backlog starts. Resetting
// it after every review could hide an outage throughout a long session.
// Once visible, keep showing progress even as the count drops below the
// burst threshold. When a user needs to act, show only the more specific
// recovery message. A second “Offline” warning would suggest waiting for
// a connection could fix missing server history.

import { needsRecovery } from "./recovery.ts";
import { store } from "./store.ts";

import type { Store, SyncState } from "./types.ts";

// One deadline per continuous backlog, shared across views. A burst can
// surface immediately. Keep the count visible until the last ordered echo.
const delay = 10000;
const burst = 10;
export function createPendingNotice(status: Store<SyncState>) {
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
    if (!pending || needsRecovery(state)) return notice.publish("");
    const count = pending === 1 ? "One change" : pending.toLocaleString() + " changes";
    notice.publish((offline ? "Offline" : "Syncing") + " · " + count + " saved on this device");
  }
  const detach = status.subscribe(() => {
    const state = status.getSnapshot();
    if (!state.pending || needsRecovery(state) || state.pending >= burst || notice.getSnapshot())
      show();
    else timer ??= setTimeout(show, delay);
  });
  return {
    view: { subscribe: notice.subscribe, getSnapshot: notice.getSnapshot },
    dispose() {
      detach();
      stop();
      notice.clear();
    },
  };
}
