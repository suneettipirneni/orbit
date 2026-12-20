import type { RowChange } from "./table.ts";
import type { Store } from "../store.ts";

export type RowBatch = Readonly<Record<string, readonly RowChange<unknown>[]>>;

/**
 * Describe a local read. Every input that can change the result, including
 * sort order and filters, belongs in the key. A cache hit reuses the first
 * loader for that key. Dependency names can be broader than the key since
 * one committed edit may invalidate several related views.
 *
 * Keep network work in SyncAdapter. Waiting for a remote response here
 * would make the first render depend on connectivity.
 */
export type LiveQuery<T> = {
  /** Optional fast path for a complete, ordered batch from the local writer. */
  projectRows?: (base: T, tables: readonly string[], rows: RowBatch) => T | undefined;
  key: string;
  /**
   * "collection" matches every changed collection page. "media"
   * matches completed attachment changes. Narrower keys only match
   * when the adapter supplies them. A query key alone does not create
   * a subscription to remote changes.
   */
  dependencies?: readonly string[];
  /**
   * Keep cached results current by default. Set false for an expensive
   * on-demand view. A matching change evicts its idle snapshot, so the
   * next open reads fresh data. Subscribers, pending reads and optimistic
   * edits always keep a query active.
   */
  refreshWhenInactive?: boolean;
  /** Subscribe once per cached view. A missing projection or result requests a reread. */
  observe?: (commit: (project?: (base: T) => T | undefined) => void) => () => void;
  load: (signal: AbortSignal) => Promise<T> | T;
  /**
   * Optional value to show if the first local read fails. For example, a
   * library screen can use null to render its own Retry button. The error
   * stays available through getError(). Later failures preserve whatever
   * the user was already reading. Omit this to reject ready on cold failure.
   */
  initialErrorValue?: T;
};

export interface Resource<T> extends Store<T> {
  /** Stable key used to match this entry across updates. */
  readonly key: string;
  /** Resolve a retained route handle after eviction. A closed profile stays closed. */
  current(): Resource<T>;
  /** Shared promise for the current cold read. Stable once a snapshot exists. */
  readonly ready: Promise<void>;
  /** Whether a snapshot is available for synchronous reads. */
  readonly hasValue: boolean;
  /** The latest read error. A subsequent successful read clears it. */
  getError(): unknown;
  /** Join an in-flight read. Use invalidate if that read may predate a commit. */
  refresh(): Promise<void>;
  /** Discard an older read in flight and wait for fresh local data. */
  invalidate(): Promise<void>;
  /** Publish a committed local change underneath any outstanding edits. */
  update(project: (value: T) => T): void;
  /** Return a one-shot settlement function. Call without an argument to roll back. */
  optimistic(project: (value: T) => T): (commit?: (value: T) => T) => void;
}
