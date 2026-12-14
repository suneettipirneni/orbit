import type { ConflictHost, ConflictInbox } from "./conflicts.js";
export * from "./conflicts.js";
export function selectSnapshot<T, S>(source: Store<T>, select: (value: T) => S): () => S;
export interface Store<T> {
  /** Notifications carry no data. Read the current snapshot synchronously. */
  subscribe(listener: () => void): () => void;
  /** Stable by reference until a change. For resources await ready first. */
  getSnapshot(): T;
}
export type LiveQuery<T> = {
  key: string;
  dependencies?: readonly string[];
  load: (signal: AbortSignal) => Promise<T> | T;
};
export interface Resource<T> extends Store<T> {
  readonly key: string;
  /** Shared cold-read promise. Background refreshes never replace it. */
  readonly ready: Promise<void>;
  readonly hasValue: boolean;
  getError(): unknown;
  refresh(): Promise<void>;
  /** Discard an older read in flight and wait for fresh local data. */
  invalidate(): Promise<void>;
  /** Publish a committed local change underneath any outstanding edits. */
  update(project: (value: T) => T): void;
  /** Return a one-shot settlement function. Call without an argument to roll back. */
  optimistic(project: (value: T) => T): (commit?: (value: T) => T) => void;
}
export interface SyncPage {
  /** A canceled host long poll can return local counters without a server reply. */
  interrupted?: boolean;
  /** Only the local owner can prove that the current review is unaffected. */
  reviewChanged?: boolean;
  /** The server refused this credential. Pause until explicit retry. */
  accessDenied?: boolean;
  /** Relay protocol mismatch. No new local cursor has been acknowledged. */
  updateRequired?: "app" | "server";
  seedRemaining?: number;
  receiving?: number;
  cursor: number;
  pending: number;
  conflicts: number;
  more: boolean;
  changed: boolean;
  keys?: readonly string[];
}
export interface SyncAdapter {
  /** Hydrate local backlog and conflict counts even when the relay is unreachable. */
  local?(): Promise<Pick<
    SyncPage,
    "cursor" | "pending" | "conflicts" | "receiving" | "seedRemaining"
  > | null>;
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
  affects?: readonly string[];
  optimistic?: (input: I) => (receipt?: O) => void;
}
export type SyncState = Readonly<{
  accessDenied?: boolean;
  updateRequired?: "app" | "server";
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
}>;
export function describeSyncUpdate(state: Pick<SyncState, "updateRequired" | "pending">): string;
export function describeInitialMedia(
  state: Pick<SyncState, "seedRemaining" | "offline" | "accessDenied">,
): string;
export function mediaKeys(html: string): Set<string>;
export function mediaView(media: Store<SyncState>, html: string): Store<number>;
export interface SyncClient extends Store<SyncState> {
  readonly conflicts: ConflictInbox;
  /** Quiet during fast saves. A slow or large outbox shows a live count until drained. */
  readonly pendingNotice: Store<string>;
  readonly media: Store<SyncState>;
  read<T>(query: LiveQuery<T>): Promise<T>;
  preload<T>(query: LiveQuery<T>): Resource<T>;
  prefetch<T>(query: LiveQuery<T>): void;
  retry<T>(query: LiveQuery<T>): Promise<void>;
  invalidate(keys: readonly string[]): void;
  mutate<I, O>(
    command: (input: I) => Promise<O>,
    input: I,
    options?: MutationOptions<I, O>,
  ): Promise<O>;
  connect(adapter: SyncAdapter): () => void;
  disconnect(): void;
  setActive(active: boolean): void;
  syncNow(): void;
  dispose(): void;
}
export function createSyncClient(options?: {
  capacity?: number;
  conflicts?: ConflictHost;
}): SyncClient;

export interface Packet {
  id: string;
  body: string;
}
/** Only the server can supply a verdict, and only in the collection log. */
export interface ReceivedPacket extends Packet {
  verdict?: "accepted" | "rebased" | "conflict" | "staged" | "legacy";
}
export interface OutboxPage {
  cursor: number;
  packets: Packet[];
  /** Optional fixed-width opaque media labels. Never include raw filenames. */
  index?: string;
  want?: string;
  scanning?: boolean;
  /** Next encrypted initial attachment chunk, selected by the private journal. */
  seed?: string;
}
type AsyncValue<T> = T | Promise<T>;
export interface RelayStore {
  /** Read the durable cursor and a bounded prefix of the sealed outbox in commit order. */
  pending(limit?: number): AsyncValue<OutboxPage>;
  /** Read the ordered suffix after a stored packet. A missing anchor or
   * incomplete fragment returns the current cursor and no packets. */
  pendingAfter?(id: string, limit: number): AsyncValue<OutboxPage>;
  /** Authenticate and apply the packet, advancing the cursor atomically. */
  apply(cursor: number, packet: ReceivedPacket): AsyncValue<{ changed: string[] }>;
  /** Authenticate a complete review asset without advancing the log. */
  preview?(
    head: number,
    entries: (Packet & { cursor: number })[],
  ): AsyncValue<{ changed: string[] }>;
  /** Verify and checkpoint initial bytes outside the ordered incremental log. */
  seedChunk?(id: string, bytes: Uint8Array): AsyncValue<{ changed: string[] }>;
  seedFailed?(id: string): AsyncValue<void>;
  /** Commit a contiguous prefix of up to 16 small entries. Zero delegates the first to apply. */
  applyGroup?(
    entries: (ReceivedPacket & { cursor: number })[],
  ): AsyncValue<{ applied: number; changed: string[] }>;
  status(): AsyncValue<Pick<SyncPage, "pending" | "cursor" | "conflicts" | "seedRemaining">>;
}
export function createRelayAdapter(options: {
  channel?: "collection" | "media";
  url: string;
  token: string;
  store: RelayStore;
  fetch?: typeof fetch;
  /** Overlap one read-only delta page with local replay. Defaults to true. */
  readAhead?: boolean;
  /** Allow one durable batch to upload during replay. Requires immutable pendingAfter rows. */
  uploadAhead?: boolean;
}): {
  local(): Promise<
    Pick<SyncPage, "pending" | "cursor" | "conflicts" | "seedRemaining" | "receiving">
  >;
  step(wait: boolean, signal: AbortSignal): Promise<SyncPage>;
  exchange(
    signal: AbortSignal,
    wait?: boolean,
  ): Promise<{ page: OutboxPage; head: number; changes: (ReceivedPacket & { cursor: number })[] }>;
};
