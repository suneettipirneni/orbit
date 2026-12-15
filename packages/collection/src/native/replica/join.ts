import { inspectReplica } from "./inspect.ts";
import { join } from "node:path";
import { openCollection, openMediaJournal } from "@orbit/anki-core";

// Validate in staging. A seed starts before the first log entry. Accepting
// a later cursor would skip history when this device makes its first pull.
// Close the database before checking attachments or publishing the profile.
export async function verifyReplicaSeed(stage: string, key: string, remaining: number) {
  {
    using db = openCollection(join(stage, "collection.anki2"));
    const stream = inspectReplica(db);
    if (
      stream.state !== "paired" ||
      stream.cursor !== 0 ||
      db.query("PRAGMA quick_check")[0]?.[0] !== "ok"
    )
      throw Error("Invalid snapshot database.");
    const status = db.invoke<{ pending: number; conflicts: number }>("OrbitSync", {
      action: "enable",
      key: key,
    });
    if (status.pending || status.conflicts) throw Error("A seed must have a clean outbox.");
  }
  if (remaining) {
    const journal = openMediaJournal(join(stage, "collection.media"), key);
    const status = await journal<{ seedRemaining?: number }>("status");
    if (status.seedRemaining !== remaining)
      throw Error("This native engine cannot resume the initial attachments.");
  }
}
