// Replay the suffix against the clean projection while offering one
// original operation at a time. Already recorded IDs disappear from the
// work list, including those accepted after the snapshot was published.
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { openCollection } from "@orbit/anki-core";
import { recoveryQueue } from "@orbit/anki-core/maintenance";
import { snapshotAnkiDatabase } from "@orbit/anki-renderer/node/snapshot";
import { createRelayAdapter, syncRecovery } from "@orbit/sync-client";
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
    if (local.status().pending) throw Error("A recovery snapshot must have a clean queue.");
    const queue = recoveryQueue(db, scratch);
    const adapter = createRelayAdapter({
      url: config.url,
      token: config.token,
      readAhead: false,
      store: {
        pending: () => queue.borrow(() => local.pending(1)),
        status: local.status,
        apply: local.applyCooperatively,
        applyGroup: local.applyGroup,
      },
    });
    for (;;) {
      signal.throwIfAborted();
      const before = local.status().cursor;
      const page = await adapter.step(false, signal);
      if (syncRecovery(page) || page.pending)
        throw Error("Recovery stopped before all decisions were confirmed.");
      if (!page.more && !queue.hasWork()) break;
      if (page.cursor <= before)
        throw Error("The relay did not confirm the next recovery operation.");
    }
    queue.finish();
    if (db.query("PRAGMA quick_check")[0]?.[0] !== "ok")
      throw Error("Recovered collection failed verification.");
  }
  await rm(scratch);
}
