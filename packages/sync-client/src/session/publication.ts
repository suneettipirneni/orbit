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
import type { SyncAdapter, SyncCounts, SyncPage, RecoveryReason, SyncState } from "./types.ts";

export interface Readers {
  /** Current progress or outcome. */
  status: WritableStore<SyncState>;
  /** Restricts which records the operation can affect. */
  scope: "collection" | "media";
  /** Marks dependent queries for refresh. */
  invalidate(keys: readonly string[]): void;
  /** Host integration used to connect the sync session. */
  adapter: SyncAdapter;
}

type Change = Pick<SyncPage, "keys" | "activeChanged">;

// A shared database has multiple observers, but only one applies a page.
// Both paths update readers. Only the applying session tells its peers.
//
//    exchange -> publish -> adapter.changed -> other session -> publish
//                     |                                           |
//                   queries                                    queries
//
// A local notification carries no evidence of network health. Preserve
// the receiving session's lastSync, recovery state and counters until
// its own local read completes, even if the sender is fully caught up.
export function publishSharedChange(readers: Readers, change: Change) {
  const prior = readers.status.getSnapshot();
  publish(readers, prior, prior, change);
}

export function publishPage(
  readers: Readers,
  page: SyncPage,
  counts: SyncCounts,
  recovery: RecoveryReason | undefined,
) {
  const prior = readers.status.getSnapshot();
  const confirmed = !recovery && !page.interrupted;
  const next = {
    ...counts,
    ...recovery,
    offline: !!recovery || (!confirmed && prior.offline),
    lastSync: confirmed ? Date.now() : prior.lastSync,
  };
  const activeChanged = publish(readers, prior, next, page.changed ? page : undefined);
  if (page.changed) readers.adapter.changed?.(page.keys ?? [readers.scope], activeChanged);
}

function publish(
  { status, scope, invalidate }: Readers,
  prior: SyncState,
  next: SyncState,
  change?: Change,
) {
  // An initial file can arrive at cursor zero. A sibling tab can also
  // announce an edit before local() returns its new cursor. Give each
  // change a fresh revision even if the next exchange repeats a cursor.
  const previous = prior.revision ?? 0;
  const revision = change ? Math.max(next.cursor, previous + 1) : previous;
  const collection = scope === "collection";
  const activeChanged = collection && !!change && change.activeChanged !== false;
  status.publish(
    Object.freeze({
      ...next,
      revision,
      ...(collection && {
        activeRevision: activeChanged ? revision : (prior.activeRevision ?? 0),
      }),
      ...(!collection && change?.keys && { keys: Object.freeze([...change.keys]) }),
    }),
  );

  if (change) {
    // A library watching "collection" must also refresh for "notes:[1]".
    // The cache deduplicates a query that watches both.
    const keys = change.keys ?? [];
    invalidate(keys.includes(scope) ? keys : [scope, ...keys]);
  }
  return activeChanged;
}
