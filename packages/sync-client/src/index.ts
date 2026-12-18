// Start here if this is your first sync engine. Each device keeps its own
// copy of the data (a replica). Reads go to this copy even when the
// network is down. The relay orders edits in a numbered log. A cursor
// marks the last position applied locally and a checkpoint identifies
// the history through that position. A mismatch stops the next upload.
//
// Follow one offline edit.
//
//   1. A temporary layer can show the new value immediately.
//   2. The host saves the change and its encrypted outgoing operation
//      together. This durable queue is the outbox.
//   3. On reconnect the relay compares the submitted versions and records
//      its decision. Other devices read that decision in log order.
//   4. When this device sees its own operation again (an echo), it can
//      retire the queued change without applying the same edit twice.
//
// A local receipt confirms durability on this device. A competing edit
// can still win at the relay, so retain the alternative for comparison.
//
// The general path for commands that opt into optimistic updates is
//
//   input --> optimistic layer ---------------------> current view
//     |                                                   ^
//     +-----> local command --> receipt --> base + layers -+
//                   |                            ^
//                   v                            |
//              durable outbox --> relay --> ordered replay
//
// Read commands/mutations.ts for the part before the local result (the receipt),
// queries/resource.ts for how the view is drawn, and session/channel.ts for how a saved
// edit reaches the relay. The host owns the database. The TypeScript
// client coordinates these pieces without needing a React component.
//
// Use one client per open collection. Disconnecting is reversible and keeps
// reads warm. Dispose on profile replacement so even identical query keys
// cannot give the next profile a previous user's cached data.

export { createSyncClient } from "./client.ts";
export type * from "./types.ts";
export type * from "./relay/types.ts";
export type * from "./conflicts/types.ts";
export { submitCommand } from "./commands/receipt.ts";
export { selectSnapshot } from "./store.ts";
export { describeSyncUpdate, syncRecovery } from "./session/recovery.ts";
export { InvalidSyncPacket } from "./relay/delta.ts";
export {
  syncDiagnostics,
  type QueueSample,
  type StreamSample,
  type DeviceSample,
  type RelaySample,
} from "./diagnostics.ts";
export { createProfilePause, type ProfilePause, type PauseStorage } from "./profile/pause.ts";
export { createProfileAdapter, type ProfileChannel } from "./profile/adapter.ts";
export { createBlobSync, type BlobJournal, type BlobPlan } from "./media/blobs.ts";
export { preparePacket, ReplayChanges, type ReplayReceipt } from "./relay/preparation.ts";
export { replayRecovery } from "./relay/recovery.ts";
export { createRelayAdapter } from "./relay/exchange.ts";
export { describeInitialMedia, describeMediaRecovery, mediaView } from "./media/status.ts";
export { defineQueryGroup, type QueryGroupOptions, type QueryKey } from "./query-group.ts";
export type { RowBatch } from "./queries/types.ts";
export { defineTable, type RowChange, type TableQuery, type TableSource } from "./queries/table.ts";
export { defineView } from "./queries/view.ts";
