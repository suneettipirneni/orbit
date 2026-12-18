// The attachment journal has two shortcuts beyond ordinary log replay.
// A preview can make a review image available early. A seed can fill a
// hole left by the initial snapshot. Neither is allowed to skip a log
// entry, and a preview failure must never hide a committed change.
//
//    replayed page -> optional preview -> publish installed keys
//    empty page    -> missing seed     -> publish installed keys

import { fetchSeedObject } from "./seed.ts";
import { RelayPause } from "./response.ts";
import type { ExchangeResult, RelayOptions } from "./types.ts";

export async function installAttachments(
  options: RelayOptions,
  endpoint: URL,
  result: ExchangeResult,
  keys: Set<string>,
  signal: AbortSignal,
) {
  const { store, token } = options;
  const send = options.authenticatedFetch ?? options.fetch ?? globalThis.fetch;
  const { head, preview, page, changes } = result;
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
  if (page.seed && store.seedChunk && !changes.length && !keys.size && !signal.aborted) {
    try {
      const bytes = await fetchSeedObject(send, endpoint, token, page.seed, signal, result.inline);
      const installed = await store.seedChunk(page.seed, bytes);
      for (const key of installed.changed) keys.add(key);
    } catch (error) {
      if (error instanceof RelayPause) throw error;
      if (!signal.aborted) await store.seedFailed?.(page.seed);
      throw error;
    }
  }
}
