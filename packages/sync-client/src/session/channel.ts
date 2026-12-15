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
// a full server, an old app, different history or an unreadable change
// require an explicit retry.
// If only the server needs an update, check again in a minute. Closing
// ends this session.

import { syncRecovery } from "./recovery.ts";
import { localOnlyState, localProgress } from "./local-progress.ts";

import type { Store, SyncAdapter, SyncClient, SyncState } from "../types.ts";
import type { WritableStore } from "../store.ts";

export function startSession(
  status: WritableStore<SyncState>,
  invalidate: SyncClient["invalidate"],
  adapter: SyncAdapter,
  userPause: Store<boolean>,
  active: boolean,
  scope: "media" | "collection" = "collection",
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let blocked = false,
    closed = false,
    dirty = false,
    waiting = false,
    failures = 0;
  const local = localProgress(status, adapter, scope);
  // Profile identity lasts for this connection. A missing link is a
  // normal choice, independent of whether Wi-Fi is currently available.
  //
  // local status ---- null ------> no exchange, even after foreground
  //               +-- counts ----> ordinary sync, including offline work
  //               +-- error -----> retry discovery, never assume a link
  //
  // Keep local reads and mutations independent of this background check.
  // Mounting a different profile creates a fresh connection.
  let checkingLink = !!adapter.requireLocalLink;
  let localOnly = false;
  function disable() {
    localOnly = true;
    local.cancel();
    clearTimeout(timer);
    // Clear any earlier offline warning or counts. Keep the subscription
    // alive because other tabs still need to hear about local edits.
    status.publish(localOnlyState);
  }
  // Three independent reasons can prevent a transfer. Only the source
  // of a restriction may remove it. In particular, Retry must not turn
  // off a user's pause and Resume must not clear a history mismatch.
  //
  //   app foreground + user allows sync + no recovery block -> transfer
  //   any other state                                    -> local only
  function allowed() {
    return !closed && !localOnly && active && !blocked && !userPause.getSnapshot();
  }
  function schedule(delay: number, wait = false) {
    if (!allowed()) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(wait), delay);
  }
  function wake(reconnect = false) {
    if (closed || localOnly || !active) return;
    // Even while paused, a late reply can predate this local save.
    // Keep its pending count refresh alive until a fresh measurement.
    dirty = true;
    if (userPause.getSnapshot()) {
      // A local grade is still durable. Keep its count visible even if
      // the user paused before this connection first checked the link.
      if (scope === "collection") local.written();
      return;
    }
    if (!checkingLink) local.written();
    // Interrupt an idle long poll on local writes. If an exchange is already
    // pushing changes, dirty schedules a second pass after that page settles.
    if (waiting) request?.abort();
    // A saved grade adds work, but says nothing about connectivity. Keep
    // the existing retry deadline even during a burst of offline writes.
    if (!request && (!failures || reconnect)) schedule(0);
  }
  async function run(wait: boolean) {
    if (request || !allowed()) return;
    request = new AbortController();
    waiting = wait;
    dirty = false;
    let delay = 0,
      nextWait = false;
    try {
      if (checkingLink) {
        const linked = await local.refresh(true);
        if (closed) return;
        if (!linked) return disable();
        checkingLink = false;
        if (!allowed() || request.signal.aborted) return;
      }
      const page = await adapter.step(wait, request.signal);
      // Native bridges may finish a request after unmount or a profile
      // switch. A detached session can no longer publish into this client.
      if (closed) return;
      if (!page) return disable();
      // A native idle request can wake with just local progress. Publish
      // any committed prefix without claiming a successful connection.
      const prior = status.getSnapshot();
      if (!page.interrupted) failures = 0;
      const counts = local.received(page, dirty);
      const { cursor } = page;
      // Missing hints from older owners always take the safe path.
      const reviewChanged = scope === "collection" && page.reviewChanged !== false;
      const recovery = syncRecovery(page);
      if (recovery) {
        // Preserve the last confirmed time and the local outbox. Normal
        // mutations still refresh counts without sending more credentials.
        // An operator can upgrade a relay while the app is open. Probe
        // once a minute or on reconnect, never on every local keystroke.
        blocked = page.updateRequired !== "server";
        if (!blocked) {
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
          ...recovery,
          offline: !!recovery || (page.interrupted ? prior.offline : false),
          lastSync: recovery || page.interrupted ? prior.lastSync : Date.now(),
        }),
      );
      if (page.changed) {
        // Row hints narrow the work for detail screens. They cannot
        // replace the channel itself. A library watching "collection"
        // must refresh even when a bridge returns only "notes:[1]".
        // The cache deduplicates handles watching both dependencies.
        const keys = page.keys ?? [];
        invalidate(keys.includes(scope) ? keys : [scope, ...keys]);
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
          if (!checkingLink) void local.refresh();
        }
        delay = Math.min(60000, 500 * 2 ** Math.min(failures, 7)) * (0.75 + Math.random() / 2);
      }
    } finally {
      request = undefined;
      waiting = false;
      schedule(delay, nextWait);
    }
  }
  if (!checkingLink || userPause.getSnapshot()) void local.refresh();
  const resume = () => wake(true);
  function suspend() {
    clearTimeout(timer);
    // A native owner might already have saved part of a page. Continue
    // to accept a late receipt from this same session so readers see
    // the committed prefix. The scheduling gate prevents a second page.
    request?.abort();
  }
  const detachPause = userPause.subscribe(() => {
    if (userPause.getSnapshot()) {
      suspend();
      if (!localOnly) void local.refresh();
    } else resume();
  });
  const unsubscribe = adapter.subscribe?.(() => wake(), resume);
  schedule(0);
  return {
    wake,
    retry() {
      if (userPause.getSnapshot()) return;
      blocked = false;
      resume();
    },
    setActive(value: boolean) {
      if (localOnly || active === value) return;
      active = value;
      if (value) resume();
      else suspend();
    },
    close() {
      closed = true;
      detachPause();
      local.cancel();
      suspend();
      unsubscribe?.();
    },
  };
}
