import { syncRecovery } from "../session/recovery.ts";
import { createRelayAdapter } from "./exchange.ts";
import type { RelayConnection, RelayStore } from "./types.ts";

// Replay a clean projection with one unresolved operation at a time. The
// owner selects it using the staged receipts. Even an empty initial outbox
// needs a pull for edits made by peers after the snapshot was published.
export async function replayRecovery(
  connection: RelayConnection,
  store: Pick<RelayStore, "pending" | "status" | "apply" | "applyGroup">,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  let upload = await store.pending();
  const relay = createRelayAdapter({
    ...connection,
    readAhead: false,
    store: { ...store, pending: () => upload },
  });
  for (;;) {
    signal.throwIfAborted();
    const before = upload.cursor;
    const page = await relay.step(false, signal);
    if (syncRecovery(page) || page.pending)
      throw Error("Recovery stopped before all decisions were confirmed.");
    upload = await store.pending();
    if (!page.more && !upload.packets.length) return;
    if (page.cursor <= before) throw Error("Recovery could not advance.");
  }
}
