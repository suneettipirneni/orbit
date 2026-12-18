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

import { createSchedule } from "./schedule.ts";
import { publishPage, publishSharedChange, type Readers } from "./publication.ts";
import type { SyncChange } from "./types.ts";
import type { Store } from "../store.ts";

interface ChannelOptions extends Readers {
  userPause: Store<boolean>;
  active: boolean;
}

export function startSession(options: ChannelOptions) {
  const { adapter, userPause, status, scope } = options;
  let { active } = options;
  const policy = createSchedule();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: AbortController | undefined;
  let closed = false;
  let dirty = false;
  // A second owner of the same local store can finish an upload while
  // our own request is still pending. Its signal protects the local read
  // from that older reply, without queuing another network request.
  //
  //   this session    request starts ---- stale response (cursor 7)
  //   other session           commits 8
  //   local counters          read starts -----------------> publish 8
  let progressChanged = false;
  function progress(change?: SyncChange) {
    if (closed || localOnly) return;
    progressChanged = true;
    if (change) publishSharedChange(options, change);
    void local.refresh();
  }
  // A write and a reconnect both request another page, but only a
  // reconnect makes a failure from the old connection obsolete.
  //
  //   old upload  ----------- rejects
  //                  online      |---- retry once on the new link
  //                  online -----^     (never two concurrent uploads)
  //
  // Each channel remembers this independently. A later write must not
  // downgrade a reconnect to ordinary work that waits for backoff.
  let reconnectPending = false;
  let waiting = false;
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
    return !closed && !localOnly && active && !policy.blocked && !userPause.getSnapshot();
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
    if (reconnect && request) reconnectPending = true;
    if (!checkingLink) local.written();
    // Interrupt an idle long poll on local writes. If an exchange is already
    // pushing changes, dirty schedules a second pass after that page settles.
    if (waiting) request?.abort();
    // A saved grade adds work, but says nothing about connectivity. Keep
    // the existing retry deadline even during a burst of offline writes.
    if (!request && policy.canWake(reconnect)) schedule(0);
  }
  async function run(wait: boolean) {
    if (request || !allowed()) return;
    request = new AbortController();
    waiting = wait;
    dirty = false;
    progressChanged = false;
    reconnectPending = false;
    let next = { delay: 0, wait: false };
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
      const counts = local.received(page, { dirty, progressChanged });
      const recovery = syncRecovery(page);
      next = policy.received(page, recovery, counts.pending);
      publishPage(options, page, counts, recovery);
      if (recovery) void local.refresh();
    } catch {
      // Leave the immediate follow-up in place for an obsolete failure.
      // Successful replies, including server refusals, always go through
      // received() above. They may contain a durable decision.
      if (closed || request.signal.aborted || reconnectPending) return;
      const previous = status.getSnapshot();
      if (!previous.offline) {
        status.publish(Object.freeze({ ...previous, offline: true }));
        if (!checkingLink) void local.refresh();
      }
      // Publishing is synchronous. A listener may already have called
      // syncNow() in response to the offline notice.
      if (!reconnectPending) next = policy.failed();
    } finally {
      request = undefined;
      waiting = false;
      // Publishing a receipt calls subscribers synchronously. A subscriber
      // can save another edit while this request still owns the channel.
      // Check for that work here, after the last listener has run. Only
      // shorten an idle poll so writes still respect failed-link backoff.
      if (next.wait && dirty) schedule(0);
      else schedule(next.delay, next.wait);
    }
  }
  const resume = () => wake(true);

  // Someone may finish a session on the phone, then return to a
  // laptop whose last request failed. Wi-Fi can stay connected
  // throughout, so the OS may never send an "online" event.
  //
  //   window visible --> sleeping after network failure --> pull now
  //                  --> healthy, busy or awaiting repair --> no change
  //
  // A visible window is weaker evidence than a network change. Don't
  // interrupt a healthy poll, count a local write or retry a rejection.
  // schedule() still enforces suspension, user pause and local-only mode.
  function visible() {
    const state = status.getSnapshot();
    if (!request && state.offline && !syncRecovery(state)) schedule(0);
  }
  function suspend() {
    clearTimeout(timer);
    // A native owner might already have saved part of a page. Continue
    // to accept a late receipt from this same session so readers see
    // the committed prefix. The scheduling gate prevents a second page.
    request?.abort();
  }
  // Attach the host listener before starting local reads. If the owner
  // rejects subscription, no timers or store listeners should survive.
  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = adapter.subscribe?.(() => wake(), resume, visible, progress);
  } catch (error) {
    // Some hosts call wake synchronously as they subscribe. Invalidate
    // that callback and any timer it created if installation then fails.
    closed = true;
    suspend();
    local.cancel();
    throw error;
  }
  const detachPause = userPause.subscribe(() => {
    if (userPause.getSnapshot()) {
      suspend();
      if (!localOnly) void local.refresh();
    } else resume();
  });
  if (!checkingLink || userPause.getSnapshot()) void local.refresh();
  schedule(0);
  return {
    wake,
    retry() {
      if (userPause.getSnapshot()) return;
      policy.retry();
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
