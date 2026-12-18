// A profile can be paired or entirely local. Both its collection and
// its attachments must work before the app knows which one it opened.
//
//    screen -> client.read / mutate ----------> local database
//    session -> local() -- null --------------> no transfers
//                        + counts ------------> step(wait, signal)
//                        + unreadable --------> retry local() only
//
// The host supplies two operations per channel. The shared session owns
// the decision to start, wait, retry or stop. In particular, a media
// worker must never assume it can connect because another worker could.
//
// A desktop owner answers with plain objects. Expo sends short JSON
// strings. Normalize them here so neither React nor the retry loop has
// to know which process owns the collection.

import type { SyncAdapter, SyncCounts, SyncPage } from "../session/types.ts";
import { readCounts, readPage } from "./progress.ts";

export interface ProfileChannel extends Pick<SyncAdapter, "subscribe" | "changed"> {
  /** Optional bridge field indicating whether the active view needs revalidation. */
  activeChangeKey?: string;
  /** Return null only for an unlinked profile. Throw if storage is unavailable. */
  local(): Promise<SyncCounts | null | string>;
  /** Return progress after a durable local apply. An idle poll may be interrupted. */
  step(wait: boolean, signal: AbortSignal): Promise<SyncPage | null | string>;
}

function channel(owner: ProfileChannel): SyncAdapter {
  return {
    requireLocalLink: true,
    local: async () => readCounts(await owner.local()),
    step: async (wait, signal) => readPage(await owner.step(wait, signal), owner.activeChangeKey),
    subscribe: owner.subscribe?.bind(owner),
    changed: owner.changed?.bind(owner),
  };
}

/** Connect an app to its local owner. No server URL, tokens or keys belong here. */
export function createProfileAdapter({
  collection,
  media,
}: {
  collection: ProfileChannel;
  media?: ProfileChannel;
}): SyncAdapter {
  const adapter = channel(collection);
  if (media) adapter.media = channel(media);
  return adapter;
}
