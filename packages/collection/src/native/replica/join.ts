import { checkConfirmedCopy, type SnapshotConfig, type Position } from "./confirmed.ts";
import { inspectReplica } from "./inspect.ts";
import { join } from "node:path";
import { openCollection, openMediaJournal } from "@orbit/anki-core";

// Only a derived seed with an explicit receipt may skip the log prefix.
// A conflict is part of the confirmed history and must survive a join.
// Close the database before checking attachments or publishing the profile.
export async function verifyReplicaSeed(
  stage: string,
  key: string,
  remaining: number,
  confirmed?: {
    config: SnapshotConfig;
    position: Position;
    signal: AbortSignal;
  },
) {
  {
    using db = openCollection(join(stage, "collection.anki2"));
    const stream = inspectReplica(db);
    if (
      stream.state !== "paired" ||
      stream.cursor !== (confirmed?.position.cursor ?? 0) ||
      db.query("PRAGMA quick_check")[0]?.[0] !== "ok"
    )
      throw Error("Invalid snapshot database.");
    const status = db.invoke<{ pending: number; conflicts: number }>("OrbitSync", {
      action: "enable",
      key: key,
    });
    if (status.pending || (!confirmed && status.conflicts))
      throw Error("A seed must have a clean outbox.");
  }
  if (confirmed)
    await checkConfirmedCopy(stage, confirmed.config, confirmed.position, confirmed.signal);
  if (remaining) {
    const journal = openMediaJournal(join(stage, "collection.media"), key);
    const status = await journal<{ seedRemaining?: number }>("status");
    if (status.seedRemaining !== remaining)
      throw Error("This native engine cannot resume the initial attachments.");
  }
}
