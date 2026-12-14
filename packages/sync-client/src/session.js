// Only the host adapter knows how to open the collection or authenticate.
// One outstanding request per client. Local commands never await this loop.
export function startSession(status, invalidate, adapter, scope = "collection") {
  let timer, request;
  let active = true,
    denied = false,
    closed = false,
    dirty = false,
    waiting = false,
    failures = 0;
  function mediaProgress(page) {
    return scope === "media"
      ? { receiving: page.receiving ?? 0, seedRemaining: page.seedRemaining ?? 0 }
      : {};
  }
  function schedule(delay, wait = false) {
    if (closed || denied || !active) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(wait), delay);
  }
  function wake(reconnect = false) {
    if (closed) return;
    if (status.getSnapshot().offline) void refreshLocal();
    // Interrupt an idle long poll on local writes. If an exchange is already
    // pushing changes, dirty schedules a second pass after that page settles.
    dirty = true;
    if (waiting) request?.abort();
    // A saved grade adds work, but says nothing about connectivity. Keep
    // the existing retry deadline even during a burst of offline writes.
    if (!request && (!failures || reconnect)) schedule(0);
  }
  async function run(wait) {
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
        active = false;
        return;
      }
      failures = 0;
      const { cursor, pending, conflicts } = page;
      if (page.accessDenied) {
        // Preserve the last confirmed time and the local outbox. Normal
        // mutations still refresh counts without sending more credentials.
        denied = true;
        status.publish(
          Object.freeze({
            ...status.getSnapshot(),
            cursor,
            pending,
            conflicts,
            ...mediaProgress(page),
            offline: true,
            accessDenied: true,
          }),
        );
        void refreshLocal();
        return;
      }
      status.publish(
        Object.freeze({
          cursor,
          pending,
          conflicts,
          // Acknowledgements and idle polls move transport state without
          // replacing a card that the user is currently reading.
          // A completed seed file can refresh a face at cursor zero.
          revision: page.changed
            ? scope === "media"
              ? Math.max(cursor, (status.getSnapshot().revision ?? 0) + 1)
              : cursor
            : (status.getSnapshot().revision ?? 0),
          ...mediaProgress(page),
          ...(scope === "media" && page.changed && page.keys
            ? { keys: Object.freeze([...page.keys]) }
            : {}),
          offline: false,
          lastSync: Date.now(),
        }),
      );
      if (page.changed) {
        invalidate(page.keys ?? [scope]);
        adapter.changed?.(page.keys ?? [scope]);
      }
      nextWait = !dirty && !page.more && pending === 0;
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
          void refreshLocal();
        }
        delay = Math.min(60000, 500 * 2 ** Math.min(failures, 7)) * (0.75 + Math.random() / 2);
      }
    } finally {
      request = undefined;
      waiting = false;
      schedule(delay, nextWait);
    }
  }
  // An offline write can finish while a retry is still waiting on the
  // network. Only the latest local read can publish, and only until a
  // commit receipt or a successful page supersedes its snapshot.
  let generation = 0;
  async function refreshLocal() {
    if (!adapter.local) return;
    const reading = ++generation;
    const initial = status.getSnapshot();
    try {
      const local = await adapter.local();
      if (closed || !local || reading !== generation || status.getSnapshot() !== initial) return;
      const { cursor, pending, conflicts } = local;
      // Only an ordered echo can retire pending packets. A bridge may
      // still have a cached count from just before a local receipt.
      if (cursor < initial.cursor || (cursor === initial.cursor && pending < initial.pending))
        return;
      if (
        cursor === initial.cursor &&
        pending === initial.pending &&
        conflicts === initial.conflicts &&
        (local.seedRemaining ?? 0) === (initial.seedRemaining ?? 0) &&
        (local.receiving ?? 0) === (initial.receiving ?? 0)
      )
        return;
      status.publish(
        Object.freeze({ ...initial, cursor, pending, conflicts, ...mediaProgress(local) }),
      );
    } catch {
      // The transport loop owns error and retry reporting.
    }
  }
  void refreshLocal();
  const resume = () => wake(true);
  const unsubscribe = adapter.subscribe?.(() => wake(), resume);
  schedule(0);
  return {
    wake,
    retry() {
      denied = false;
      resume();
    },
    setActive(value) {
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
      clearTimeout(timer);
      request?.abort();
      unsubscribe?.();
    },
  };
}
