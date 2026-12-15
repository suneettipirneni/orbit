// Blob bytes travel separately so a slow download cannot delay a small
// edit. This adapter fits the same session as the ordinary change log.
// The journal decides what is durable. The session owns retries and pause.
//
//   disk event ---> wake idle poll
//   step ---------> plan ----> recovered files -> publish locally
//                        +---> sealed packets  -> ordered relay step
//
// Multiple callers may share a journal. Only one can move its cursor or
// write a staging file at a time, so they join the same in-flight step.

import { createRelayAdapter } from "../relay/exchange.ts";
import type { OutboxPage, RelayOptions, RelayStore } from "../relay/types.ts";
import type { SyncPage } from "../session/types.ts";

export type BlobPlan = OutboxPage | { installed: string[] };

export interface BlobJournal extends Pick<
  RelayStore,
  "status" | "apply" | "preview" | "seedChunk" | "seedFailed"
> {
  /** Finish interrupted installs first. Return local dependency keys if
   * files became visible, otherwise supply the next sealed upload page. */
  plan(): BlobPlan | Promise<BlobPlan>;
}

export function createBlobSync({
  store,
  ...options
}: Pick<RelayOptions, "url" | "token" | "fetch"> & { store: BlobJournal }) {
  let active: Promise<SyncPage> | undefined;
  let request: AbortController | undefined;
  let idle = false;
  let closed = false;
  // A media exchange always reads one page. Keep it only until the
  // exchange settles, so large packets aren't retained between polls.
  let planned: OutboxPage | undefined;
  const relay = createRelayAdapter({
    ...options,
    channel: "media",
    store: {
      pending: () => planned!,
      status: () => store.status(),
      preview: store.preview?.bind(store),
      seedChunk: store.seedChunk?.bind(store),
      seedFailed: store.seedFailed?.bind(store),
      apply(cursor, packet) {
        idle = false;
        return store.apply(cursor, packet);
      },
    },
  });

  async function run(wait: boolean, signal?: AbortSignal): Promise<SyncPage> {
    request = new AbortController();
    const stop = signal ? AbortSignal.any([signal, request.signal]) : request.signal;
    idle = wait;
    try {
      const page = await store.plan();
      if ("installed" in page) {
        // The cursor can already include these files. Refresh readers
        // without claiming a successful network round trip.
        return {
          ...(await store.status()),
          changed: true,
          keys: ["media", ...page.installed],
          more: true,
          interrupted: true,
        };
      }
      // A profile may close while its asynchronous journal is scanning.
      // Never submit those packets after the session has been cancelled.
      stop.throwIfAborted();
      planned = page;
      idle = wait && !page.scanning && !page.packets.length && !page.seed;
      return await relay.step(idle, stop);
    } catch (error) {
      if (!stop.aborted || closed) throw error;
      return { ...(await store.status()), changed: false, more: true, interrupted: true };
    }
  }

  return {
    local: relay.local,
    step(wait: boolean, signal?: AbortSignal) {
      if (closed) throw Error("Media replica closed.");
      return (active ??= run(wait, signal).finally(() => {
        planned = undefined;
        idle = false;
        request = undefined;
        active = undefined;
      }));
    },
    wake() {
      if (idle) request?.abort();
    },
    interrupt() {
      request?.abort();
    },
    close() {
      closed = true;
      request?.abort();
    },
  };
}
