import { createSyncClient } from "../client.ts";
import { createProfilePause, type PauseStorage } from "../profile/pause.ts";
import type { RowBatch } from "../queries/types.ts";
import type { ConflictHost } from "../conflicts/types.ts";

interface AttachmentPage {
  entries: { cursor: number; name: string; previous: string | null; incoming: string | null }[];
  next: number | null;
}

export interface ExpoProfile {
  addListener(
    event: "onTablesChanged",
    listener: (change: { tables: string[]; rows?: RowBatch }) => void,
  ): { remove(): void };
  orbitPause(paused: boolean | null): Promise<boolean | null>;
  orbitJournal(request: string): Promise<string>;
  orbitMediaJournal(request: string): Promise<string>;
  exportMediaConflict(cursor: number, digest: string): Promise<string>;
}

export function expoPauseStorage(db: ExpoProfile): PauseStorage {
  return {
    read: () => db.orbitPause(null),
    async write(paused) {
      if ((await db.orbitPause(paused)) !== paused)
        throw Error("Could not save the sync preference.");
    },
  };
}

export function createExpoProfile(db: ExpoProfile) {
  const journal = async (request: object) =>
    JSON.parse(await db.orbitJournal(JSON.stringify(request)));
  const conflicts: ConflictHost = {
    inspect: (before, cardId) => journal({ action: "inspectConflicts", before, cardId }),
    resolve: ({ id, version, choice }) =>
      journal({ action: "resolveConflict", id, version, choice }),
  };
  const client = createSyncClient({
    subscribeTables(changed) {
      const listener = db.addListener("onTablesChanged", ({ tables, rows }) =>
        changed(tables, rows),
      );
      return () => listener.remove();
    },
    uploadStatus: (operationId) => journal({ action: "uploadStatus", operationId }),
    conflicts,
  });
  const attachments = {
    async read(
      before: number | null,
      _signal: AbortSignal,
      name?: string,
    ): Promise<AttachmentPage> {
      const raw = await db.orbitMediaJournal(
        JSON.stringify({ action: "conflictPage", before, name }),
      );
      return JSON.parse(raw) ?? { entries: [], next: null };
    },
    async copy({
      cursor,
      name,
      digest,
    }: {
      cursor: number;
      name: string;
      digest: string;
    }): Promise<string> {
      const raw = await db.orbitMediaJournal(
        JSON.stringify({ action: "recoverConflict", cursor, name, digest }),
      );
      return JSON.parse(raw).name;
    },
    export: (cursor: number, digest: string) => db.exportMediaConflict(cursor, digest),
  };
  return { client, pause: createProfilePause(expoPauseStorage(db)), attachments };
}
