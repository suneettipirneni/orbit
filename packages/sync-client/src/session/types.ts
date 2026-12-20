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

// Host snapshots can report several flags. Once normalized, a pause has
// exactly one actionable cause. Boolean reasons are present only when true.
export type RecoveryReason = {
  [K in keyof SyncRecovery]-?: {
    [P in K]-?: Exclude<SyncRecovery[P], undefined | false>;
  } & { [P in Exclude<keyof SyncRecovery, K>]?: never };
}[keyof SyncRecovery];

/**
 * The result of one exchange after the host has saved what it could.
 * For example, receiving positions 41 through 60 and committing only
 * through 47 means cursor is 47 and more is true. The next request will
 * ask for 48 again. Advancing to 60 here would lose thirteen changes.
 */
export interface SyncPage extends SyncRecovery {
  /** A canceled host long poll can return local counters without a server reply. */
  interrupted?: boolean;
  /** Only the local owner can prove that the active view is unaffected. */
  activeChanged?: boolean;
  /** Amount of seed data still to transfer. */
  seedRemaining?: number;
  /** Number of incoming entries still to process. */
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

/** Dependency hints from a sibling session that already committed locally. */
export interface SyncChange {
  /** Keys identifying the relevant entries. */
  keys: readonly string[];
  /** Whether the active collection changed during sync. */
  activeChanged?: boolean;
}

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
  /**
   * Subscribe to host events. A save wakes an idle poll. A network
   * change can replace a stale connection. Returning to a visible
   * window only shortens a network retry, leaving healthy polls alone.
   * Call progress() when another session has committed to shared storage.
   * It reads local counters without starting or interrupting an exchange.
   * Pass changed dependencies only when visible data changed. A plain
   * acknowledgment must leave live queries and active views alone.
   */
  subscribe?(
    wake: () => void,
    online: () => void,
    visible: () => void,
    progress: (change?: SyncChange) => void,
  ): () => void;
  /** Reports a change to the underlying data. */
  changed?(keys: readonly string[], activeChanged: boolean): void;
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
    activeRevision?: number;
    seedRemaining?: number;
    receiving?: number;
    cursor: number;
    pending: number;
    conflicts: number;
    offline: boolean;
    lastSync: number;
  }
>;
