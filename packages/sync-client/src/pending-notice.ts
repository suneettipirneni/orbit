// The timer belongs to the client so navigating between screens cannot
// restart the grace period. Set it once when a backlog starts. Resetting
// it after every review could hide an outage throughout a long session.
// Once visible, keep showing progress even as the count drops below the
// burst threshold. Access and upgrade notices supply their own guidance.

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
    const { pending, offline, accessDenied, updateRequired } = status.getSnapshot();
    if (!pending || accessDenied || updateRequired) return notice.publish("");
    const count = pending === 1 ? "One change" : pending.toLocaleString() + " changes";
    notice.publish((offline ? "Offline" : "Syncing") + " · " + count + " saved on this device");
  }
  const detach = status.subscribe(() => {
    const { pending, accessDenied, updateRequired } = status.getSnapshot();
    if (!pending || accessDenied || updateRequired || pending >= burst || notice.getSnapshot())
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

// Both native shells and the web workspace use the same status selector.
// An update never consumes queued edits or changes the current review.
export function describeSyncUpdate({
  updateRequired,
  pending,
}: Pick<SyncState, "updateRequired" | "pending">) {
  if (!updateRequired) return "";
  const target = updateRequired === "app" ? "Orbit" : "the Orbit Sync server";
  const action = "Update " + target + " to resume syncing.";
  if (!pending) return action;
  return (
    action +
    " " +
    (pending === 1 ? "One change" : pending.toLocaleString() + " changes") +
    " saved on this device."
  );
}
