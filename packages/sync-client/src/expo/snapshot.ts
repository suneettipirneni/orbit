import { createRelayAdapter } from "../relay/exchange.ts";
import { RelayPause } from "../relay/response.ts";
import type { OutboxPage } from "../relay/types.ts";
import { syncRecovery } from "../session/recovery.ts";
import { applyCollection } from "./collection.ts";
import { counts, type ExpoConnection } from "./connection.ts";

export interface ExpoSnapshot extends Pick<ExpoConnection, "orbitPack" | "orbitUnpack"> {
  prepareOrbitSnapshot(mode: "pair" | "rotate" | "rebuild", source: string): Promise<string>;
  orbitSnapshotRequest(
    id: string,
    headers: Record<string, string>,
    body: string,
  ): ReturnType<ExpoConnection["orbitRequest"]>;
  orbitSnapshotStatus(id: string): Promise<string>;
  orbitSnapshotPending(id: string): Promise<string>;
  orbitSnapshotApply(id: string, entries: string): Promise<string>;
  finishOrbitSnapshot(id: string, publish: boolean): Promise<void>;
}

interface Plan {
  id: string;
  url: string;
  confirmed?: { cursor: number; checkpoint: string };
  rebuild: boolean;
}

// Keep the active profile out of the staged copy's request and storage paths.
// A failed history check must leave the previous directory and keys untouched.
export async function installExpoSnapshot(
  db: ExpoSnapshot,
  mode: "pair" | "rotate" | "rebuild",
  source: string,
) {
  const plan: Plan = JSON.parse(await db.prepareOrbitSnapshot(mode, source));
  let publish = false;
  try {
    if (plan.confirmed) await verify(db, plan, plan.confirmed);
    publish = true;
  } finally {
    await db.finishOrbitSnapshot(plan.id, publish);
  }
}

async function verify(
  db: ExpoSnapshot,
  { id, url, rebuild }: Plan,
  receipt: NonNullable<Plan["confirmed"]>,
) {
  const signal = new AbortController().signal;
  let upload: OutboxPage = { cursor: receipt.cursor, checkpoint: receipt.checkpoint, packets: [] };
  const apply = applyCollection((entries) => db.orbitSnapshotApply(id, entries));
  const relay = createRelayAdapter({
    url,
    readAhead: false,
    codec: { encode: (hex) => db.orbitPack(hex), decode: (text) => db.orbitUnpack(text) },
    async authenticatedFetch(_, { headers, body }) {
      const reply = await db.orbitSnapshotRequest(id, headers, body!);
      return new Response(reply.status === 200 ? reply.body : null, {
        status: reply.status,
        headers: reply.headers,
      });
    },
    store: {
      pending: () => upload,
      status: () => counts(db.orbitSnapshotStatus(id)),
      applyGroup: apply,
      apply: (cursor, packet) => apply([{ cursor, ...packet }]),
    },
  });
  // Probe without committing any suffix. A fresh install starts at the
  // verified prefix, even when other devices have already moved on.
  try {
    await relay.exchange(signal);
  } catch (error) {
    if (error instanceof RelayPause && error.reason.historyMismatch)
      throw Error("The relay has a different sync history. Check with the owner before retrying.");
    throw error;
  }
  if (!rebuild) return;
  // Rust selects the next unresolved packet from the original outbox.
  // Even an empty queue needs one pull for edits made after the snapshot.
  upload = JSON.parse(await db.orbitSnapshotPending(id));
  for (;;) {
    const before = upload.cursor;
    const page = await relay.step(false, signal);
    if (syncRecovery(page) || page.pending)
      throw Error("Recovery stopped before all decisions were confirmed.");
    upload = JSON.parse(await db.orbitSnapshotPending(id));
    if (!page.more && !upload.packets.length) return;
    if (page.cursor <= before) throw Error("Recovery could not advance.");
  }
}
