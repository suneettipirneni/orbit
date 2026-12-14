// Only the host adapter knows how to open the collection or authenticate.
// One outstanding request per client. Local commands never await this loop.
export function startSession(status, invalidate, adapter, scope = "collection") {
  let timer, request;
  let active = true,
    closed = false,
    dirty = false,
    waiting = false,
    failures = 0;
  function schedule(delay, wait = false) {
    if (closed || !active) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(wait), delay);
  }
  function wake() {
    // Interrupt an idle long poll on local writes. If an exchange is already
    // pushing changes, dirty schedules a second pass after that page settles.
    dirty = true;
    if (waiting) request?.abort();
    if (!request) schedule(0);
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
      status.publish(
        Object.freeze({
          cursor,
          pending,
          conflicts,
          // Acknowledgements and idle polls move transport state without
          // replacing a card that the user is currently reading.
          revision: page.changed ? cursor : (status.getSnapshot().revision ?? 0),
          ...(scope === "media" ? { receiving: page.receiving ?? 0 } : {}),
          offline: false,
          lastSync: Date.now(),
        }),
      );
      if (page.changed) {
        invalidate(page.keys ?? [scope]);
        adapter.changed?.();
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
        if (!previous.offline) status.publish(Object.freeze({ ...previous, offline: true }));
        delay = Math.min(60000, 500 * 2 ** Math.min(failures, 7)) * (0.75 + Math.random() / 2);
      }
    } finally {
      request = undefined;
      waiting = false;
      schedule(delay, nextWait);
    }
  }
  const unsubscribe = adapter.subscribe?.(wake);
  schedule(0);
  return {
    wake,
    setActive(value) {
      if (active === value) return;
      active = value;
      if (value) wake();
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
