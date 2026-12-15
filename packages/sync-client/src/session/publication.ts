// A saved page has three different audiences. An echo can move the
// progress display without changing data. A rename changes the library
// without interrupting a review. A competing grade may change all three.
//
//                      status      library      current review
//   our own echo         yes
//   deck rename          yes          yes
//   peer grade           yes          yes              yes
//
// Publish one immutable snapshot first, including any recovery reason.
// If entry 41 committed and 42 failed verification, readers must see
// both the new data through 41 and the reason we stopped there.

import type { WritableStore } from "../store.ts";
import type { SyncAdapter, SyncCounts, SyncPage, SyncRecovery, SyncState } from "./types.ts";

export interface Readers {
  status: WritableStore<SyncState>;
  scope: "collection" | "media";
  invalidate(keys: readonly string[]): void;
  adapter: SyncAdapter;
}

export function publishPage(
  { status, scope, invalidate, adapter }: Readers,
  page: SyncPage,
  counts: SyncCounts,
  recovery: SyncRecovery | undefined,
) {
  const prior = status.getSnapshot();
  const collection = scope === "collection";
  // Older owners may not know which changes affect an active question.
  // In that case revalidate the question rather than risk a stale grade.
  const activeChanged = collection && page.activeChanged !== false;
  let revision = prior.revision ?? 0;
  if (page.changed) {
    // An initial media file can arrive at cursor zero. Two such arrivals
    // must still produce separate revisions for the image subscribers.
    revision = collection ? page.cursor : Math.max(page.cursor, revision + 1);
  }
  const confirmed = !recovery && !page.interrupted;
  status.publish(
    Object.freeze({
      ...counts,
      revision,
      ...(collection && {
        activeRevision: page.changed && activeChanged ? page.cursor : (prior.activeRevision ?? 0),
      }),
      ...(!collection && page.changed && page.keys && { keys: Object.freeze([...page.keys]) }),
      ...recovery,
      offline: !!recovery || (!confirmed && prior.offline),
      lastSync: confirmed ? Date.now() : prior.lastSync,
    }),
  );

  if (!page.changed) return;
  // Row hints supplement the channel. A library watching "collection"
  // must refresh even when a bridge returns only "notes:[1]". The cache
  // deduplicates a query that watches both.
  const keys = page.keys ?? [];
  invalidate(keys.includes(scope) ? keys : [scope, ...keys]);
  adapter.changed?.(page.keys ?? [scope], activeChanged);
}
