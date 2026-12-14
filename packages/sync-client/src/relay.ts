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
import { createTransport, AccessDenied, HistoryMismatch, UpdateRequired } from "./transport.ts";
import { fetchSeedObject } from "./seed.ts";
import { applyDeltas, deltaWindow, standardWindow } from "./delta.ts";

import type { RelayAdapter, RelayOptions, OutboxPage, ExchangeResult } from "./relay-types.ts";
import type { Transfer } from "./read-ahead.ts";
import type { SyncPage } from "./types.ts";

// An adapter for any host that can supply an encrypted outbox and atomic
// apply. The browser app proxies this through its private collection owner.
export function createRelayAdapter(options: RelayOptions): RelayAdapter {
  const {
    token,
    store,
    channel = "collection",
    fetch: send = globalThis.fetch,
    readAhead = true,
    uploadAhead = false,
  } = options;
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

  async function step(wait: boolean, signal: AbortSignal): Promise<SyncPage> {
    let result: ExchangeResult;
    try {
      result = await exchange(signal, wait);
    } catch (error) {
      if (error instanceof HistoryMismatch || error instanceof UpdateRequired) {
        // A retry must return to the durable queue. A receipt remembered
        // from a replaced server is no longer safe to seek past.
        ahead.discard();
        uploads.reset();
        return {
          ...(await store.status()),
          changed: false,
          more: false,
          ...(error instanceof HistoryMismatch
            ? { historyMismatch: true }
            : { updateRequired: error.target }),
        };
      }
      if (!(error instanceof AccessDenied)) throw error;
      return { ...(await store.status()), changed: false, more: false, accessDenied: true };
    }
    const { head, changes, page, preview } = result;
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
    let replay;
    try {
      replay = await applyDeltas(store, changes, collection, signal);
    } catch (error) {
      ahead.discard();
      throw error;
    }
    const { keys, invalidPacket } = replay;
    if (invalidPacket !== undefined) {
      // An HTTP receipt records that the relay stored an upload. It
      // cannot tell us which incoming changes this device verified.
      // Drop both shortcuts so Retry rereads the durable queue.
      ahead.discard();
      uploads.reset();
      return {
        ...(await store.status()),
        invalidPacket,
        changed: keys.size > 0,
        keys: keys.size ? [channel, ...keys] : [],
        more: false,
      };
    }
    // Ordered replay is authoritative. A corrupt or obsolete speculative
    // response never stalls catch-up or conceals a committed page.
    if (
      !signal.aborted &&
      store.preview &&
      Array.isArray(preview) &&
      preview.length > 0 &&
      preview.length <= 8
    ) {
      try {
        const installed = await store.preview(head, preview, result.checkpoints?.head);
        for (const key of installed.changed) keys.add(key);
      } catch {
        // A changed turn or a failed early read falls back to regular replay.
      }
    }
    // Pull ordered replacements and tombstones first. An initial file can
    // fill a gap only when we have caught up with the media stream.
    if (
      !collection &&
      page.seed &&
      store.seedChunk &&
      !changes.length &&
      !keys.size &&
      !signal.aborted
    ) {
      try {
        const bytes = await fetchSeedObject(
          send,
          endpoint,
          token,
          page.seed,
          signal,
          result.inline,
        );
        if (!bytes)
          return { ...(await store.status()), changed: false, more: false, accessDenied: true };
        const installed = await store.seedChunk(page.seed, bytes);
        for (const key of installed.changed) keys.add(key);
      } catch (error) {
        if (!signal.aborted) await store.seedFailed?.(page.seed);
        throw error;
      }
    }
    const status = await store.status();
    if (status.cursor !== end || signal.aborted) ahead.discard();
    uploads.applied(status.cursor);
    return {
      ...status,
      changed: keys.size > 0,
      keys: keys.size ? [channel, ...keys] : [],
      more:
        status.cursor < head ||
        (!collection && (page.scanning === true || !!(status.seedRemaining && store.seedChunk))),
    };
  }
  return { step, exchange, local: async () => store.status() };
}
