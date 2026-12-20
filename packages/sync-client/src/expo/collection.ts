import type { PacketCodec } from "../relay/types.ts";
import { createRelayAdapter } from "../relay/exchange.ts";
import { preparePacket, ReplayChanges } from "../relay/preparation.ts";
import type { LogEntry, RelayAdapter } from "../relay/types.ts";
import type { ProfileChannel } from "../profile/adapter.ts";
import { connection, counts, singleStep, type ExpoConnection } from "./connection.ts";

export interface ExpoCollection extends ExpoConnection {
  /** Native bridge for local status. */
  orbitLocalStatus(): Promise<string>;
  /** Native bridge for pending. */
  orbitPending(limit: number, after: string | null): Promise<string>;
  /** Native bridge for apply. */
  orbitApply(entries: string): Promise<string>;
  /** Registers a listener for host updates. */
  addListener(event: "onCollectionWake", listener: () => void): { remove(): void };
}

export function applyCollection(write: (entries: string) => Promise<string>) {
  const run = async (request: object) => JSON.parse(await write(JSON.stringify(request)));
  return async (entries: LogEntry[]) => {
    if (entries.length !== 1) return run({ action: "applyGroup", entries });
    const [packet] = entries;
    const result = await preparePacket(run, packet.cursor, packet);
    return { ...result, applied: 1 };
  };
}

export function createExpoCollection(db: ExpoCollection, codec?: PacketCodec): ProfileChannel {
  let relay: RelayAdapter | undefined;
  let changes = new ReplayChanges();
  const status = () => counts(db.orbitLocalStatus());
  async function pending(limit = 64, after: string | null = null) {
    return JSON.parse(await db.orbitPending(limit, after));
  }

  // A grade can interleave between native commits. Accumulate invalidations
  // observed against the actual turn at each commit, even on partial replay.
  const commit = applyCollection((entries) => db.orbitApply(entries));
  async function apply(entries: LogEntry[]) {
    const result = await commit(entries);
    changes.observe(result);
    return result;
  }

  return {
    local: () => db.orbitLocalStatus(),
    subscribe(wake) {
      const listener = db.addListener("onCollectionWake", wake);
      return () => listener.remove();
    },
    step: singleStep(async (wait, signal) => {
      relay ??= createRelayAdapter({
        ...(await connection(db, codec)),
        uploadAhead: true,
        store: {
          status,
          pending,
          pendingAfter: (id, limit) => pending(limit, id),
          applyGroup: apply,
          apply: (cursor, packet) => apply([{ cursor, ...packet }]),
        },
      });
      changes = new ReplayChanges();
      const result = await relay.step(wait, signal);
      return { ...result, activeChanged: changes.activeChanged };
    }),
  };
}
