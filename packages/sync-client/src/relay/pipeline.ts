// There are three positions in a collection exchange. Only the store can
// advance the durable one. Suppose the local cursor is 40 and the relay
// reports head 90, but the reply fits only entries 41 through 56.
//
//   local commit    response end                  server head
//       40 ----[ 41 ... 56 ]----[ still to pull ]---- 90
//       |               |                               |
//   restart here    may prefetch here           may upload from here
//
// If replay fails at 50 the next pull starts at the stored cursor 49.
// Discard the speculative read at 56. Using head as a checkpoint would
// silently skip every decision from 50 to 90, including our own echoes.
// The media channel has a separate cursor and never borrows these offsets.

import { createUploadWindow, combineUpload } from "./upload-window.ts";
import { createReadAhead } from "./read-ahead.ts";
import { createTransport } from "./transport.ts";
import { deltaWindow, standardWindow } from "./delta.ts";
import type { RelayOptions, OutboxPage, ExchangeResult } from "./types.ts";
import type { Transfer } from "./read-ahead.ts";

// Everything in this pipeline is disposable. Only an ordered apply
// recorded by the owner can advance the durable local cursor.
export function createPipeline(options: RelayOptions) {
  const { store, channel = "collection", readAhead = true, uploadAhead = false } = options;
  const { endpoint, requestPage: sendPage } = createTransport(options);
  const collection = channel === "collection";
  let packetLimit = standardWindow;
  const uploads = createUploadWindow(store);
  let acceptedBase64 = false;
  // A collection receipt is a temporary shortcut. On restart we can
  // resend the original edits. A preview already put a file on disk, so
  // its receipt survives restart and comes from the media store instead.
  // An upload starting at the previous head already checks that position.
  function requestPage(page: OutboxPage, signal: AbortSignal, wait: boolean, encoded: boolean) {
    const previousUpload = uploads.head > page.cursor ? uploads.receipt : undefined;
    return sendPage(page, signal, wait, encoded, collection ? previousUpload : page.receipt);
  }
  const ahead = createReadAhead(requestPage);

  async function exchange(signal: AbortSignal, wait = false): Promise<ExchangeResult> {
    const page = await uploads.pending(packetLimit);
    // On a failed exchange, retry at the standard bound. A relay may
    // have been replaced or rolled back while a client was offline.
    packetLimit = standardWindow;
    const encodedUpload = acceptedBase64 && page.packets.length > 0;
    acceptedBase64 = false;
    const { compact, encoded, ...result } = await transfer(page, signal, wait, encodedUpload);
    if (compact) packetLimit = deltaWindow;
    acceptedBase64 = encoded;
    return result;
  }

  function transfer(
    page: OutboxPage,
    signal: AbortSignal,
    wait: boolean,
    encodedUpload: boolean,
  ): Promise<Transfer> {
    // First uploads replace a speculative read. Later batches can use
    // the previous receipt to upload alongside that read.
    const following = uploads.head > 0 && page.packets.length > 0;
    const read = ahead.take(following ? { ...page, packets: [] } : page, signal);
    if (!read) return requestPage(page, signal, wait && !uploads.head, encodedUpload);
    if (!following) return read;
    const next = {
      cursor: uploads.head,
      checkpoint: uploads.receipt?.checkpoint,
      packets: page.packets,
    };
    return combineUpload(read, requestPage(next, signal, false, encodedUpload), page);
  }

  // The page is valid but we haven't applied it yet. Use the response
  // end as a guess for the next read. finish() checks the guess.
  async function prefetch(result: ExchangeResult, signal: AbortSignal) {
    const { head, changes, page } = result;
    if (collection) uploads.stored(page.packets, head, result.checkpoints?.head);
    const end = page.cursor + changes.length;
    if (collection && packetLimit === deltaWindow && !signal.aborted) {
      if (uploadAhead && end === head) {
        await uploads.pipeline(page, changes, ahead, signal, acceptedBase64);
      } else if (readAhead && end < head) {
        // A grade saved during this request may already need the next
        // exchange. Subsequent writes can accompany a buffered pull.
        if (end < uploads.head || !(await store.status()).pending)
          ahead.start({ cursor: end, checkpoint: result.checkpoints?.end, packets: [] }, signal);
      }
    }
  }

  return {
    endpoint,
    exchange,
    prefetch,
    discardRead: ahead.discard,
    reset() {
      ahead.discard();
      uploads.reset();
    },
    finish(cursor: number, end: number, signal: AbortSignal) {
      if (cursor !== end || signal.aborted) ahead.discard();
      uploads.applied(cursor);
    },
  };
}
