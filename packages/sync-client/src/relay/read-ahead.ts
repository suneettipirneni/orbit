// A page is one batch of changes. Read-ahead means starting the next
// download while the device is still saving this batch. We can hide some
// of the network delay without opening a second writer to the collection.
//
//   network   [receive N] [--------- request N+1 ---------]
//   storage               [apply N] [check cursor]        [apply N+1]
//                                     |
//                       mismatch --> discard and request from storage
//
// A buffered request may already have reached the server. Aborting it
// only stops waiting for the reply. Its packets stay in the outbox until
// ordered replay, so discarding a response is safe across cancellation,
// a partial commit, or a new local grade.

import type { ExchangeResult, Packet, OutboxPage } from "./types.ts";

// Negotiation only takes effect once the exact buffered page is consumed.
export interface Transfer extends ExchangeResult {
  /** Use condensed spacing when space is limited. */
  compact: boolean;
  /** Serialized representation of the value. */
  encoded: boolean;
}
type Read = (
  page: OutboxPage,
  signal: AbortSignal,
  wait: boolean,
  encoded: boolean,
) => Promise<Transfer>;
export type ReadAhead = ReturnType<typeof createReadAhead>;

// Only one response may be ahead of local replay. The server has already
// confirmed this offset, but the store must commit it before consumption.
export function createReadAhead(read: Read) {
  let buffered:
    | {
        request: OutboxPage;
        controller: AbortController;
        lifetime: AbortSignal;
        page: Promise<Transfer>;
      }
    | undefined;

  function discard() {
    buffered?.controller.abort();
    buffered = undefined;
  }

  function start(request: OutboxPage, signal: AbortSignal, encoded = false) {
    discard();
    const controller = new AbortController();
    const lifetime = AbortSignal.any([controller.signal, signal, AbortSignal.timeout(15000)]);
    const page = read(request, lifetime, false, encoded);
    // A network error may arrive before the current commit finishes.
    // Only a consumer at this exact cursor should observe that error.
    page.catch(() => {});
    buffered = { request, controller, lifetime, page };
  }

  function take(page: OutboxPage, signal: AbortSignal) {
    const next = buffered;
    if (!next) return;
    if (
      next.request.cursor !== page.cursor ||
      // The server predicted this digest before local replay finished.
      // Use the buffer only if the committed ID sequence agrees.
      next.request.checkpoint !== page.checkpoint ||
      !matchesPrefix(next.request.packets, page.packets) ||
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
function matchesPrefix(batch: Packet[], pending: Packet[]) {
  if (!batch.length) return !pending.length;
  return (
    batch.length <= pending.length &&
    batch.every(({ id, body }, index) => id === pending[index].id && body === pending[index].body)
  );
}
