import type { SyncRecovery } from "@orbit/sync-client";

export interface SyncSettings {
  automatic: boolean;
  mediaEnabled: boolean;
  periodicMinutes: number;
  endpoint: string;
  timeoutSeconds: number;
}

export function validSyncSettings(value: unknown): value is SyncSettings {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.automatic === "boolean" &&
    typeof s.mediaEnabled === "boolean" &&
    typeof s.endpoint === "string" &&
    typeof s.periodicMinutes === "number" &&
    Number.isSafeInteger(s.periodicMinutes) &&
    s.periodicMinutes >= 0 &&
    typeof s.timeoutSeconds === "number" &&
    Number.isInteger(s.timeoutSeconds) &&
    s.timeoutSeconds >= 30 &&
    s.timeoutSeconds <= 99999
  );
}

export interface OrbitSyncStatus extends SyncRecovery {
  cursor: number;
  pending: number;
  conflicts: number;
  offline: boolean;
  lastSync: number;
}

export interface SyncOverview extends SyncSettings {
  /** Which service can exchange this collection. Pausing keeps the same mode. */
  mode: "local" | "anki" | "orbit";
  orbit?: OrbitSyncStatus;
  signedIn: boolean;
  account: string;
  server: string;
  settingsVersion: string;
  lastSync: number;
  cards: number;
  notes: number;
  decks: number;
}

export interface SyncActivity {
  orbit?: OrbitSyncStatus;
  collectionActive: boolean;
  mediaActive: boolean;
  mediaTicket: string | null;
  mediaStopping: boolean;
  mediaLog: { id: number; run: string | null; at: number; message: string }[];
  events: { at: number; source: "Collection" | "Media"; message: string }[];
}
export type FullSyncDirection = "upload" | "download";

export interface CollectionTransfer {
  phase: "sync" | "upload" | "download" | "media";
  status: string;
  transferred: number;
  total: number;
  stopping: boolean;
  counts: { added: [string, string]; removed: [string, string] } | null;
}
