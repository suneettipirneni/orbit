// A channel is one independent stream of work. We use one for collection
// edits and another for files. An idle poll is a request the server can
// hold open until a peer edits something. A wake tells us there is local
// work to send. The dirty flag remembers a wake until the next run.
//
// One scheduler per channel. Each run owns one adapter step, which may
// internally overlap network I/O with local replay. Only its finally block
// schedules the next run while the step is in flight.
//
//   start / resume ---> exchange ---+-- backlog or dirty --> exchange
//                         ^         +-- caught up ---------> idle poll
//                         |         +-- network error -----> retry timer
//                         |         +-- operator or user action -> paused
//                         +----------- retry / reconnect / wake as allowed
//
// An edit can interrupt a step started as an idle poll. During an
// ordinary upload it sets dirty and lets the step finish. Cancellation
// cannot tell us whether a server committed a write, so the local queue
// always survives until replay. Backgrounding suspends work. Revocation,
// an old app, different server history or an unreadable change requires
// an explicit retry.
// If only the server needs an update, check again in a minute. Closing
// ends this session.

import { needsRecovery } from "./recovery.ts";
import { localProgress } from "./local-progress.ts";

import type { SyncAdapter, SyncClient, SyncState } from "./types.ts";
import type { WritableStore } from "./store.ts";

export function startSession(
  status: WritableStore<SyncState>,
  invalidate: SyncClient["invalidate"],
  adapter: SyncAdapter,
  scope: "media" | "collection" = "collection",
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let active = true,
    paused = false,
    closed = false,
    dirty = false,
    waiting = false,
    failures = 0;
  const local = localProgress(status, adapter, scope);
  function schedule(delay: number, wait = false) {
    if (closed || paused || !active) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(wait), delay);
  }
  function wake(reconnect = false) {
    if (closed || !active) return;
    local.written();
    // Interrupt an idle long poll on local writes. If an exchange is already
    // pushing changes, dirty schedules a second pass after that page settles.
    dirty = true;
    if (waiting) request?.abort();
    // A saved grade adds work, but says nothing about connectivity. Keep
    // the existing retry deadline even during a burst of offline writes.
    if (!request && (!failures || reconnect)) schedule(0);
  }
  async function run(wait: boolean) {
    if (request || closed || !active) return;
    request = new AbortController();
    waiting = wait;
    dirty = false;
    let delay = 0,
      nextWait = false;
    try {
      const page = await adapter.step(wait, request.signal);
      // Native bridges may finish a request after unmount or a profile
      // switch. A detached session can no longer publish into this client.
      if (closed) return;
      if (!page) {
        // A local-only profile has no outbox to sample on each grade.
        active = false;
        local.cancel();
        return;
      }
      // A native idle request can wake with just local progress. Publish
      // any committed prefix without claiming a successful connection.
      const prior = status.getSnapshot();
      if (!page.interrupted) failures = 0;
      const counts = local.received(page, dirty);
      const { cursor } = page;
      // Missing hints from older owners always take the safe path.
      const reviewChanged = scope === "collection" && page.reviewChanged !== false;
      const recovery = needsRecovery(page);
      if (recovery) {
        // Preserve the last confirmed time and the local outbox. Normal
        // mutations still refresh counts without sending more credentials.
        // An operator can upgrade a relay while the app is open. Probe
        // once a minute or on reconnect, never on every local keystroke.
        paused = page.updateRequired !== "server";
        if (!paused) {
          failures = 1;
          delay = 60000;
        }
      }
      // A page can both update the UI and pause the session. If 41 was
      // saved and 42 failed verification, publish revision 41 together
      // with the warning about 42. Keep the last successful sync time.
      status.publish(
        Object.freeze({
          ...counts,
          // Acknowledgements and idle polls move transport state without
          // replacing a card that the user is currently reading.
          // A completed seed file can refresh a face at cursor zero.
          revision: page.changed
            ? scope === "media"
              ? Math.max(cursor, (prior.revision ?? 0) + 1)
              : cursor
            : (prior.revision ?? 0),
          ...(scope === "collection" && {
            reviewRevision: page.changed && reviewChanged ? cursor : (prior.reviewRevision ?? 0),
          }),
          ...(scope === "media" && page.changed && page.keys
            ? { keys: Object.freeze([...page.keys]) }
            : {}),
          ...(recovery && {
            accessDenied: page.accessDenied,
            updateRequired: page.updateRequired,
            historyMismatch: page.historyMismatch,
            invalidPacket: page.invalidPacket,
          }),
          offline: recovery || (page.interrupted ? prior.offline : false),
          lastSync: recovery || page.interrupted ? prior.lastSync : Date.now(),
        }),
      );
      if (page.changed) {
        invalidate(page.keys ?? [scope]);
        adapter.changed?.(page.keys ?? [scope], reviewChanged);
      }
      if (recovery) {
        void local.refresh();
        return;
      }
      nextWait = !dirty && !page.interrupted && !page.more && counts.pending === 0;
      if (nextWait) delay = 20;
    } catch {
      if (closed) return;
      if (!request.signal.aborted) {
        // Jitter reconnects so devices coming online together spread their
        // retries out. Intentional pauses and wake-ups never count as failures.
        failures++;
        const previous = status.getSnapshot();
        if (!previous.offline) {
          status.publish(Object.freeze({ ...previous, offline: true }));
          void local.refresh();
        }
        delay = Math.min(60000, 500 * 2 ** Math.min(failures, 7)) * (0.75 + Math.random() / 2);
      }
    } finally {
      request = undefined;
      waiting = false;
      schedule(delay, nextWait);
    }
  }
  void local.refresh();
  const resume = () => wake(true);
  const unsubscribe = adapter.subscribe?.(() => wake(), resume);
  schedule(0);
  return {
    wake,
    retry() {
      paused = false;
      resume();
    },
    setActive(value: boolean) {
      if (active === value) return;
      active = value;
      if (value) resume();
      else {
        clearTimeout(timer);
        request?.abort();
      }
    },
    close() {
      closed = true;
      local.cancel();
      clearTimeout(timer);
      request?.abort();
      unsubscribe?.();
    },
  };
}
