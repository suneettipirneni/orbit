// Only one response may be ahead of local replay. The server has already
// confirmed this offset, but the store must commit it before consumption.
export function createReadAhead(read) {
  let buffered;

  function discard() {
    buffered?.controller.abort();
    buffered = undefined;
  }

  function start(cursor, signal, packets = [], encoded = false) {
    discard();
    const controller = new AbortController();
    const lifetime = AbortSignal.any([controller.signal, signal, AbortSignal.timeout(15000)]);
    const page = read({ cursor, packets }, lifetime, false, encoded);
    // A network error may arrive before the current commit finishes.
    // Only a consumer at this exact cursor should observe that error.
    page.catch(() => {});
    buffered = { cursor, packets, controller, lifetime, page };
  }

  function take(page, signal) {
    const next = buffered;
    if (!next) return;
    if (
      next.cursor !== page.cursor ||
      !matchesPrefix(next.packets, page.packets) ||
      next.lifetime.aborted ||
      signal.aborted
    ) {
      discard();
      return;
    }
    buffered = undefined;
    // The next step owns cancellation while it waits for the response.
    const cancel = () => next.controller.abort();
    signal.addEventListener("abort", cancel, { once: true });
    return next.page.finally(() => signal.removeEventListener("abort", cancel));
  }

  return { start, take, discard };
}

// A new grade displaces a buffered pull. For an upload, it may extend
// the queue but cannot change which packets the receipt acknowledges.
function matchesPrefix(batch, pending) {
  if (!batch.length) return !pending.length;
  return (
    batch.length <= pending.length &&
    batch.every(({ id, body }, index) => id === pending[index].id && body === pending[index].body)
  );
}
