import { createRelayAdapter } from "../relay/exchange.ts";
import { InvalidSyncPacket } from "../relay/delta.ts";
import type { LogEntry, RelayAdapter } from "../relay/types.ts";
import type { ProfileChannel } from "../profile/adapter.ts";
import { connection, counts, singleStep, type ExpoConnection } from "./connection.ts";

export interface ExpoCollection extends ExpoConnection {
  orbitLocalStatus(): Promise<string>;
  orbitPending(limit: number, after: string | null): Promise<string>;
  orbitApply(entries: string): Promise<string>;
  addListener(event: "onCollectionWake", listener: () => void): { remove(): void };
}

export function applyCollection(write: (entries: string) => Promise<string>) {
  return async (entries: LogEntry[]) => {
    const result = JSON.parse(await write(JSON.stringify(entries)));
    if (result.invalidPacket) throw new InvalidSyncPacket();
    return result;
  };
}

export function createExpoCollection(db: ExpoCollection): ProfileChannel {
  let relay: RelayAdapter | undefined;
  let activeChanged = false;
  const status = () => counts(db.orbitLocalStatus());
  async function pending(limit = 64, after: string | null = null) {
    return JSON.parse(await db.orbitPending(limit, after));
  }

  // A grade can interleave between native commits. Accumulate invalidations
  // observed against the actual turn at each commit, even on partial replay.
  const commit = applyCollection((entries) => db.orbitApply(entries));
  async function apply(entries: LogEntry[]) {
    const result = await commit(entries);
    activeChanged ||= result.activeChanged;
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
        ...(await connection(db)),
        uploadAhead: true,
        store: {
          status,
          pending,
          pendingAfter: (id, limit) => pending(limit, id),
          applyGroup: apply,
          apply: (cursor, packet) => apply([{ cursor, ...packet }]),
        },
      });
      activeChanged = false;
      const result = await relay.step(wait, signal);
      return { ...result, activeChanged };
    }),
  };
}
