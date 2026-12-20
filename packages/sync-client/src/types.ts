// Public client surface. Each domain owns the contracts it implements.
import type { ConflictInbox } from "./conflicts/types.ts";
import type { Store } from "./store.ts";
import type { LiveQuery, Resource } from "./queries/types.ts";
import type { UploadReceipt } from "./commands/upload.ts";
import type { MutationOptions } from "./commands/mutations.ts";
import type { SyncAdapter, SyncState } from "./session/types.ts";

export type { Store, LiveQuery, Resource, MutationOptions };
export type * from "./session/types.ts";
export type * from "./commands/upload.ts";

export interface SyncClient extends Store<SyncState> {
  /** Unresolved changes that need a decision. */
  readonly conflicts: ConflictInbox;
  /** The user's choice for this client, independent of connectivity and recovery. */
  readonly paused: Store<boolean>;
  /** Suspend new transfers on both channels while retaining local capture and reads. */
  setPaused(paused: boolean): void;
  /** Quiet during fast saves. A slow or large outbox shows a live count until drained. */
  readonly pendingNotice: Store<string>;
  /** Media resources associated with the collection. */
  readonly media: Store<SyncState>;
  /** Read the current view immediately when warm, including any optimistic layers. */
  read<T>(query: LiveQuery<T>): Promise<T>;
  /** Start a read and return a stable handle to pass to a view or a Suspense boundary. */
  preload<T>(query: LiveQuery<T>): Resource<T>;
  /** Starts loading the data ahead of navigation. */
  prefetch<T>(query: LiveQuery<T>): void;
  /** Join a pending read, refresh warm data, or replace a failed cold handle. */
  retry<T>(query: LiveQuery<T>): Promise<void>;
  /** Marks dependent queries for refresh. */
  invalidate(keys: readonly string[]): void;
  /** Applies a write and invalidates affected queries. */
  mutate<I, O>(
    command: (input: I) => Promise<O> | O,
    input: I,
    options?: MutationOptions<I, O>,
  ): Promise<O>;
  /** Wait for the recorded operation, including a retained conflict. Never triggers a transfer. */
  whenUploaded(operationId: string, options?: { signal?: AbortSignal }): Promise<UploadReceipt>;
  /** Replace the current session. Cleanup from an older connection cannot close a newer one. */
  connect(adapter: SyncAdapter): () => void;
  /** Detaches the current sync session. */
  disconnect(): void;
  /** Suspend transfers when the app goes into the background. Cached reads stay available. */
  setActive(active: boolean): void;
  /** Ask both channels to retry. Returning here does not mean the server is caught up. */
  syncNow(): void;
  /** Permanently release this collection's readers, subscriptions and network sessions. */
  dispose(): void;
}

export interface AttachmentPage {
  /** Items returned in this page. */
  entries: { cursor: number; name: string; previous: string | null; incoming: string | null }[];
  /** Continuation for the following page. */
  next: number | null;
}
