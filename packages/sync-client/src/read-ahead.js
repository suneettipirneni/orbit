// Hold at most one validated, read-only page. The predicted cursor is
// only a log offset. It never touches the store or acknowledges a write.
export function createReadAhead(read) {
  let buffered;

  function discard() {
    buffered?.controller.abort();
    buffered = undefined;
  }

  function start(cursor, signal) {
    discard();
    const controller = new AbortController();
    const lifetime = AbortSignal.any([controller.signal, signal, AbortSignal.timeout(15000)]);
    const page = read({ cursor, packets: [] }, lifetime, false, false);
    // A network error may arrive before the current commit finishes.
    // Only a consumer at this exact cursor should observe that error.
    page.catch(() => {});
    buffered = { cursor, controller, lifetime, page };
  }

  function take(page, signal) {
    const next = buffered;
    if (!next) return;
    if (
      next.cursor !== page.cursor ||
      page.packets.length ||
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
