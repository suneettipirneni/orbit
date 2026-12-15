import type { ConflictInbox } from "./conflicts/types.ts";

/**
 * A store holds one current value, called its snapshot. A notification
 * means “read again”. This lets React compare snapshots synchronously
 * even if multiple edits finished before it could render.
 */
export interface Store<T> {
  /** Notifications carry no data. Read the current snapshot synchronously. */
  subscribe(listener: () => void): () => void;
  /** Stable by reference until a change. For resources await ready first. */
  getSnapshot(): T;
}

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
  key: string;
  /**
   * "collection" matches every changed collection page. "media"
   * matches completed attachment changes. Narrower keys only match
   * when the adapter supplies them. A query key alone does not create
   * a subscription to remote changes.
   */
  dependencies?: readonly string[];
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
  readonly key: string;
  /** Resolve a retained route handle after eviction. A closed profile stays closed. */
  current(): Resource<T>;
  /** Shared cold-read promise. Background refreshes never replace it. */
  readonly ready: Promise<void>;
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

/**
 * Reasons to pause instead of repeatedly sending the same request.
 * The owner reports one of these with the last saved cursor. The
 * session copies it into the snapshot so the UI can explain how to
 * resume while the user keeps studying. A successful retry clears it.
 */
export interface SyncRecovery {
  /** The server refused this credential. Pause until explicit retry. */
  accessDenied?: boolean;
  /** The server and this device disagree on previously saved history. */
  historyMismatch?: boolean;
  /** A server storage failure (HTTP 507). Local saves still use device storage. */
  serverStorageFull?: boolean;
  /** First encrypted change this device could not verify. Cursor stays before it. */
  invalidPacket?: number;
  /** Relay protocol mismatch. No new local cursor has been acknowledged. */
  updateRequired?: "app" | "server";
}

/**
 * The result of one exchange after the host has saved what it could.
 * For example, receiving positions 41 through 60 and committing only
 * through 47 means cursor is 47 and more is true. The next request will
 * ask for 48 again. Advancing to 60 here would lose thirteen changes.
 */
export interface SyncPage extends SyncRecovery {
  /** A canceled host long poll can return local counters without a server reply. */
  interrupted?: boolean;
  /** Only the local owner can prove that the current review is unaffected. */
  reviewChanged?: boolean;
  seedRemaining?: number;
  receiving?: number;
  /** Last position applied locally, including decisions that left the visible card unchanged. */
  cursor: number;
  /** Saved local operations whose decisions have yet to be applied here. */
  pending: number;
  /** Open comparisons, including alternative grades retained for the user. */
  conflicts: number;
  /** True when another exchange can make progress without waiting for a new edit. */
  more: boolean;
  /** True when readers need fresh data. An echo can advance cursor with changed=false. */
  changed: boolean;
  /** Additional local dependencies to refresh, such as "notes:[1]". */
  keys?: readonly string[];
}

/** Local evidence of a link. Reading these counters must never contact the relay. */
export type SyncCounts = Pick<
  SyncPage,
  "cursor" | "pending" | "conflicts" | "receiving" | "seedRemaining"
>;

/**
 * Bridge between the shared scheduling loop and the process that owns
 * the database. A step is one round of work. It can return early after
 * saving part of a batch to give local commands a turn.
 */
export interface SyncAdapter {
  /**
   * Set on a channel that can open a local-only profile. Before the
   * first exchange, read local() to establish whether a link exists.
   * A null result keeps the channel dormant until a new connection.
   * A rejected read is retryable and never authorizes an exchange.
   */
  requireLocalLink?: boolean;
  /** Hydrate local backlog and conflict counts even when the relay is unreachable. */
  local?(): Promise<SyncCounts | null>;
  /** Optional independent transfer channel. Its progress never invalidates collection views. */
  media?: Omit<SyncAdapter, "media">;
  /** Exchange one page. Allow idle polling when wait is true. Null disables sync. */
  step(wait: boolean, signal: AbortSignal): Promise<SyncPage | null>;
  /** Local writes respect backoff. A connectivity signal can retry early. */
  subscribe?(wake: () => void, online: () => void): () => void;
  changed?(keys: readonly string[], reviewChanged: boolean): void;
}

export interface MutationOptions<I, O> {
  /** Repeated calls with this action ID share the same in-flight promise. */
  id?: string;
  /** Commands in the same lane run sequentially, even after a failure. */
  lane?: string;
  /** Dependency names to refresh after a successful local commit. */
  affects?: readonly string[];
  /**
   * Runs synchronously before waiting for a lane. Return a callback that
   * settles this edit with its local receipt, or rolls it back on failure.
   * A void command has no receipt value. Use an explicit result when the
   * projection must distinguish success from failure by value.
   */
  optimistic?: (input: I) => (receipt?: O) => void;
}

/**
 * What the current device knows. If the last exchange failed, the
 * local counts can still change as the user reviews offline.
 * Cursor counts log positions. Revision tracks changes visible to
 * readers. A successful echo can advance one without the other.
 */
export type SyncState = Readonly<
  SyncRecovery & {
    /** Local invalidations for the most recent media page. */
    keys?: readonly string[];
    /** Last page that changed local data. Idle polls and clean echoes keep this stable. */
    revision?: number;
    /** Last collection change requiring review revalidation. */
    reviewRevision?: number;
    seedRemaining?: number;
    receiving?: number;
    cursor: number;
    pending: number;
    conflicts: number;
    offline: boolean;
    lastSync: number;
  }
>;
export interface SyncClient extends Store<SyncState> {
  readonly conflicts: ConflictInbox;
  /** The user's choice for this client, independent of connectivity and recovery. */
  readonly paused: Store<boolean>;
  /** Suspend new transfers on both channels while retaining local capture and reads. */
  setPaused(paused: boolean): void;
  /** Quiet during fast saves. A slow or large outbox shows a live count until drained. */
  readonly pendingNotice: Store<string>;
  readonly media: Store<SyncState>;
  /** Read the current view immediately when warm, including any optimistic layers. */
  read<T>(query: LiveQuery<T>): Promise<T>;
  /** Start a read and return a stable handle to pass to a view or a Suspense boundary. */
  preload<T>(query: LiveQuery<T>): Resource<T>;
  prefetch<T>(query: LiveQuery<T>): void;
  /** A rejected cold promise cannot recover. Reacquire the handle after retrying. */
  retry<T>(query: LiveQuery<T>): Promise<void>;
  invalidate(keys: readonly string[]): void;
  mutate<I, O>(
    command: (input: I) => Promise<O> | O,
    input: I,
    options?: MutationOptions<I, O>,
  ): Promise<O>;
  /** Replace the current session. Cleanup from an older connection cannot close a newer one. */
  connect(adapter: SyncAdapter): () => void;
  disconnect(): void;
  /** Suspend transfers when the app goes into the background. Cached reads stay available. */
  setActive(active: boolean): void;
  /** Ask both channels to retry. Returning here does not mean the server is caught up. */
  syncNow(): void;
  /** Permanently release this collection's readers, subscriptions and network sessions. */
  dispose(): void;
}
