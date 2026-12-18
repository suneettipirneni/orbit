// Replay the suffix against the clean projection while offering one
// original operation at a time. Already recorded IDs disappear from the
// work list, including those accepted after the snapshot was published.
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { openCollection } from "@orbit/anki-core";
import { snapshotAnkiDatabase } from "@orbit/anki-renderer/node/snapshot";
import { replayRecovery, type OutboxPage } from "@orbit/sync-client";
import { replica } from "../orbit-sync.ts";
import type { SnapshotConfig } from "./confirmed.ts";

export async function recoverOutbox(
  source: string,
  stage: string,
  config: SnapshotConfig,
  signal: AbortSignal,
) {
  const scratch = join(stage, "stranded.sqlite");
  await snapshotAnkiDatabase(join(source, "collection.anki2"), scratch);
  {
    using db = openCollection(join(stage, "collection.anki2"));
    const local = replica(db, config);
    db.invoke("OrbitSync", { action: "beginRecovery" });
    // Rust selects the first unresolved operation using the staged
    // receipt log. Keep one bounded page until replay changes the cursor.
    const pending = () => db.invoke<OutboxPage>("OrbitSync", { action: "recoveryPending" });
    await replayRecovery(
      { url: config.url, token: config.token },
      {
        pending,
        status: local.status,
        apply: local.applyCooperatively,
        applyGroup: local.applyGroup,
      },
      signal,
    );
    db.invoke("OrbitSync", { action: "finishRecovery" });
  }
  await rm(scratch);
}
