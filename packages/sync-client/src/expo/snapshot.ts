import type { PacketCodec } from "../relay/types.ts";
import { createRelayAdapter } from "../relay/exchange.ts";
import { RelayPause } from "../relay/response.ts";
import type { RelayConnection, RelayStore } from "../relay/types.ts";
import { replayRecovery } from "../relay/recovery.ts";
import { applyCollection } from "./collection.ts";
import { counts, type ExpoConnection } from "./connection.ts";

export interface ExpoSnapshot {
  /** Prepares a native collection snapshot for transfer. */
  prepareOrbitSnapshot(mode: "pair" | "rotate" | "rebuild", source: string): Promise<string>;
  /** Native bridge for snapshot request. */
  orbitSnapshotRequest(
    id: string,
    headers: Record<string, string>,
    body: string,
  ): ReturnType<ExpoConnection["orbitRequest"]>;
  /** Native bridge for snapshot status. */
  orbitSnapshotStatus(id: string): Promise<string>;
  /** Native bridge for snapshot pending. */
  orbitSnapshotPending(id: string): Promise<string>;
  /** Native bridge for snapshot apply. */
  orbitSnapshotApply(id: string, entries: string): Promise<string>;
  /** Releases the prepared native snapshot. */
  finishOrbitSnapshot(id: string, publish: boolean): Promise<void>;
}

interface Plan {
  /** Identifier for this plan. */
  id: string;
  /** Address used to reach this resource. */
  url: string;
  /** Whether the user has approved the proposed change. */
  confirmed?: { cursor: number; checkpoint: string };
  /** Whether to regenerate the requested content. */
  rebuild: boolean;
}

// Keep the active profile out of the staged copy's request and storage paths.
// A failed history check must leave the previous directory and keys untouched.
export async function installExpoSnapshot(
  db: ExpoSnapshot,
  mode: "pair" | "rotate" | "rebuild",
  source: string,
  codec?: PacketCodec,
) {
  const plan: Plan = JSON.parse(await db.prepareOrbitSnapshot(mode, source));
  let publish = false;
  try {
    if (plan.confirmed) await verify(db, plan, plan.confirmed, codec);
    publish = true;
  } finally {
    await db.finishOrbitSnapshot(plan.id, publish);
  }
}

async function verify(
  db: ExpoSnapshot,
  { id, url, rebuild }: Plan,
  receipt: NonNullable<Plan["confirmed"]>,
  codec?: PacketCodec,
) {
  const signal = new AbortController().signal;
  const apply = applyCollection((entries) => db.orbitSnapshotApply(id, entries));
  const connection: RelayConnection = {
    url,
    codec,
    async authenticatedFetch(_, { headers, body }) {
      const reply = await db.orbitSnapshotRequest(id, headers, body!);
      return new Response(reply.status === 200 ? reply.body : null, {
        status: reply.status,
        headers: reply.headers,
      });
    },
  };
  const store: RelayStore = {
    pending: () => ({ cursor: receipt.cursor, checkpoint: receipt.checkpoint, packets: [] }),
    status: () => counts(db.orbitSnapshotStatus(id)),
    applyGroup: apply,
    apply: (cursor, packet) => apply([{ cursor, ...packet }]),
  };
  const relay = createRelayAdapter({ ...connection, readAhead: false, store });
  // Probe without committing any suffix. A fresh install starts at the
  // verified prefix, even when other devices have already moved on.
  try {
    await relay.exchange(signal);
  } catch (error) {
    if (error instanceof RelayPause && error.reason.historyMismatch)
      throw Error("The relay has a different sync history. Check with the owner before retrying.");
    throw error;
  }
  if (rebuild) {
    await replayRecovery(
      connection,
      {
        ...store,
        pending: async () => JSON.parse(await db.orbitSnapshotPending(id)),
      },
      signal,
    );
  }
}
