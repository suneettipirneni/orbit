// Build a projection from a clean seed, never from a user's working copy.
// A working copy can include a grade that the relay has not accepted yet.
// Publishing it would silently give every new device the provisional grade.
//
//    original seed -> replay verified decisions -> SQLite backup
//                            |                          |
//                     cursor + digest ----------> encrypted manifest
//
// Both publisher and receiver compare the local receipt with the relay.
// The receiver only needs a read at that position. Later edits follow the
// normal sync path, even if the publisher has been offline for months.
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { snapshotAnkiDatabase } from "@orbit/anki-renderer/node/snapshot";
import { createRelayAdapter, syncRecovery } from "@orbit/sync-client";
import { replica } from "../orbit-sync.ts";

export type SnapshotConfig = { key: string; url: string; token: string };
export type Position = { cursor: number; checkpoint: string };

function reader(db: ReturnType<typeof openCollection>, config: SnapshotConfig) {
  const local = replica(db, config);
  // Never submit a packet, even if a migration creates work during open.
  // Check the actual outbound page at the transport boundary.
  function pending() {
    const page = local.pending();
    if (page.packets.length || local.status().pending || !page.checkpoint)
      throw Error("A confirmed snapshot requires a clean outbox and a checkpoint.");
    return { ...page, checkpoint: page.checkpoint };
  }
  const adapter = createRelayAdapter({
    url: config.url,
    token: config.token,
    store: {
      pending,
      status: local.status,
      apply: local.applyCooperatively,
      applyGroup: local.applyGroup,
    },
  });
  return { pending, adapter };
}

export async function buildConfirmedCopy(
  stage: string,
  destination: string,
  config: SnapshotConfig,
  signal: AbortSignal,
  start?: Position,
) {
  const path = join(stage, "collection.anki2");
  let position: Position;
  {
    using db = openCollection(path);
    const { adapter, pending } = reader(db, config);
    // Bind the first replay request to the same receipt we verified on
    // disk. A nonzero cursor is never inferred from a working database.
    const initial = pending();
    if (
      initial.cursor !== (start?.cursor ?? 0) ||
      (start && initial.checkpoint !== start.checkpoint)
    )
      throw Error("Snapshot replay must start at the verified receipt.");
    for (;;) {
      signal.throwIfAborted();
      const page = await adapter.step(false, signal);
      if (syncRecovery(page))
        throw Error("Replay stopped before a confirmed snapshot could be built.");
      if (!page.more) break;
    }
    const { cursor, checkpoint } = pending();
    if (!cursor) throw Error("The relay has no collection changes to snapshot.");
    // Send the committed digest back for verification, even when the last
    // replay page ended exactly at the head and there is no next page.
    await adapter.exchange(signal, false);
    position = { cursor, checkpoint };
  }
  await snapshotAnkiDatabase(path, destination);
  return position;
}

export async function checkConfirmedCopy(
  stage: string,
  config: SnapshotConfig,
  expected: Position,
  signal: AbortSignal,
) {
  using db = openCollection(join(stage, "collection.anki2"));
  const { adapter, pending } = reader(db, config);
  const { cursor, checkpoint } = pending();
  if (cursor !== expected.cursor || checkpoint !== expected.checkpoint)
    throw Error("Snapshot receipt does not match its manifest.");
  // A restore or a change of host can leave two different histories at
  // the same cursor. Require the active relay to recognize this prefix.
  await adapter.exchange(signal, false);
}
