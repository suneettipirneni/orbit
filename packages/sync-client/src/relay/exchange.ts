// One step turns an HTTP reply into evidence of a local commit.
// The network pipeline may already be fetching the next page while
// the host applies this one. Report only what the host has saved.
//
//   exchange -> prefetch -> ordered replay -> optional attachments
//                                |                     |
//                                +---- durable status -+-> session

import { createPipeline } from "./pipeline.ts";
import { applyDeltas } from "./delta.ts";
import { installAttachments } from "./attachments.ts";
import { RelayPause } from "./response.ts";
import type { RelayAdapter, RelayOptions, ExchangeResult } from "./types.ts";
import type { SyncPage } from "../session/types.ts";

export function createRelayAdapter(options: RelayOptions): RelayAdapter {
  const { store, channel = "collection" } = options;
  const collection = channel === "collection";
  const pipeline = createPipeline(options);

  async function step(wait: boolean, signal: AbortSignal): Promise<SyncPage> {
    try {
      const result = await pipeline.exchange(signal, wait);
      await pipeline.prefetch(result, signal);
      return await replayPage(result, signal);
    } catch (error) {
      // A speculative response can start past a failed local commit.
      // Never let it become the first page we read after recovery.
      if (!(error instanceof RelayPause)) {
        pipeline.discardRead();
        throw error;
      }
      pipeline.reset();
      return { ...(await store.status()), changed: false, more: false, ...error.reason };
    }
  }

  async function replayPage(result: ExchangeResult, signal: AbortSignal): Promise<SyncPage> {
    const { head, changes, page } = result;
    const end = page.cursor + changes.length;
    const { keys, invalidPacket, complete } = await applyDeltas(store, changes, collection, signal);
    if (invalidPacket !== undefined) {
      // An HTTP receipt records that the relay stored an upload. It
      // cannot tell us which incoming changes this device verified.
      // Drop both shortcuts so Retry rereads the durable queue.
      pipeline.reset();
      return {
        ...(await store.status()),
        invalidPacket,
        changed: keys.size > 0,
        keys: keys.size ? [channel, ...keys] : [],
        more: false,
      };
    }
    // After a local write failure, report files already installed before
    // asking the same disk to stage a preview. The journal can reach head
    // before the last rename succeeds, so incomplete replay needs a retry
    // even when the saved cursor looks current.
    if (!collection && complete)
      await installAttachments(options, pipeline.endpoint, result, keys, signal);
    const status = await store.status();
    pipeline.finish(status.cursor, end, signal);
    return {
      ...status,
      changed: keys.size > 0,
      keys: keys.size ? [channel, ...keys] : [],
      more:
        !complete ||
        status.cursor < head ||
        (!collection && (page.scanning === true || !!(status.seedRemaining && store.seedChunk))),
    };
  }
  return { step, exchange: pipeline.exchange, local: async () => store.status() };
}
