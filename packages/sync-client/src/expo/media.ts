import { createBlobSync } from "../media/blobs.ts";
import { InvalidSyncPacket } from "../relay/delta.ts";
import type { ProfileChannel } from "../profile/adapter.ts";
import { connection, counts, singleStep, type ExpoConnection } from "./connection.ts";

export interface ExpoMedia extends ExpoConnection {
  orbitMediaStatus(): Promise<string>;
  orbitMediaPlan(): Promise<string>;
  orbitMediaApply(cursor: number, id: string, body: string): Promise<string>;
  orbitMediaPreview(head: number, entries: string, checkpoint: string): Promise<string>;
  orbitMediaSeed(id: string, bytes: Uint8Array | null): Promise<string>;
  addListener(event: "onMediaWake", listener: () => void): { remove(): void };
}

export function createExpoMedia(db: ExpoMedia): ProfileChannel {
  let blobs: ReturnType<typeof createBlobSync> | undefined;
  return {
    local: () => db.orbitMediaStatus(),
    subscribe(wake) {
      const listener = db.addListener("onMediaWake", wake);
      return () => listener.remove();
    },
    step: singleStep(async (wait, signal) => {
      blobs ??= createBlobSync({
        ...(await connection(db)),
        store: {
          status: () => counts(db.orbitMediaStatus()),
          plan: async () => JSON.parse(await db.orbitMediaPlan()),
          async apply(cursor, { id, body }) {
            const result = JSON.parse(await db.orbitMediaApply(cursor, id, body));
            if (result.invalidPacket) throw new InvalidSyncPacket("media");
            return result;
          },
          async preview(head, entries, checkpoint) {
            if (!checkpoint) return { changed: [] };
            return JSON.parse(
              await db.orbitMediaPreview(head, JSON.stringify(entries), checkpoint),
            );
          },
          seedChunk: async (id, bytes) => JSON.parse(await db.orbitMediaSeed(id, bytes)),
          async seedFailed(id) {
            await db.orbitMediaSeed(id, null);
          },
        },
      });
      return blobs.step(wait, signal);
    }),
  };
}
