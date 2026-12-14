import { store } from "./store.js";

// One deadline per continuous backlog, shared across views. A burst can
// surface immediately. Keep the count visible until the last ordered echo.
const delay = 10000;
const burst = 10;
export function createPendingNotice(status) {
  const notice = store("");
  let timer;
  function stop() {
    clearTimeout(timer);
    timer = undefined;
  }
  function show() {
    stop();
    const { pending, offline, accessDenied } = status.getSnapshot();
    if (!pending || accessDenied) return notice.publish("");
    const count = pending === 1 ? "One change" : pending.toLocaleString() + " changes";
    notice.publish((offline ? "Offline" : "Syncing") + " · " + count + " saved on this device");
  }
  const detach = status.subscribe(() => {
    const { pending, accessDenied } = status.getSnapshot();
    if (!pending || accessDenied || pending >= burst || notice.getSnapshot()) show();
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
