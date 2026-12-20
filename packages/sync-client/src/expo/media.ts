import type { PacketCodec } from "../relay/types.ts";
import { createBlobSync } from "../media/blobs.ts";
import { InvalidSyncPacket } from "../relay/delta.ts";
import type { ProfileChannel } from "../profile/adapter.ts";
import { connection, counts, singleStep, type ExpoConnection } from "./connection.ts";

export interface ExpoMedia extends ExpoConnection {
  /** Native bridge for media status. */
  orbitMediaStatus(): Promise<string>;
  /** Native bridge for media plan. */
  orbitMediaPlan(): Promise<string>;
  /** Native bridge for media journal. */
  orbitMediaJournal(request: string): Promise<string>;
  /** Native bridge for media seed. */
  orbitMediaSeed(id: string, bytes: Uint8Array | null): Promise<string>;
  /** Registers a listener for host updates. */
  addListener(event: "onMediaWake", listener: () => void): { remove(): void };
}

export function createExpoMedia(db: ExpoMedia, codec?: PacketCodec): ProfileChannel {
  const journal = async (request: object) =>
    JSON.parse(await db.orbitMediaJournal(JSON.stringify(request)));
  let blobs: ReturnType<typeof createBlobSync> | undefined;
  return {
    local: () => db.orbitMediaStatus(),
    subscribe(wake) {
      const listener = db.addListener("onMediaWake", wake);
      return () => listener.remove();
    },
    step: singleStep(async (wait, signal) => {
      blobs ??= createBlobSync({
        ...(await connection(db, codec)),
        store: {
          status: () => counts(db.orbitMediaStatus()),
          plan: async () => JSON.parse(await db.orbitMediaPlan()),
          async apply(cursor, { id, body }) {
            const result = await journal({ action: "apply", cursor, packet: { id, body } });
            if (result.invalidPacket) throw new InvalidSyncPacket("media");
            return result;
          },
          async preview(head, entries, checkpoint) {
            if (!checkpoint) return { changed: [] };
            return journal({ action: "preview", head, entries, checkpoint });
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
