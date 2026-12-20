import type { ConflictPage } from "./study-conflicts.ts";
import type {
  ConflictDecision,
  ConflictReceipt,
  SyncPage,
  UploadStatus,
  SyncRecovery,
} from "@orbit/sync-client";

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

interface OrbitSyncStatus extends SyncRecovery {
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

export interface SyncCommands {
  checkSyncStatus: {
    input: Record<string, never>;
    output: { status: "Up to date" | "Changes to sync" | "Full sync required"; checked: number };
  };
  syncOverview: { input: Record<string, never>; output: SyncOverview };
  syncActivity: { input: Record<string, never>; output: SyncActivity };
  orbitConflictPage: { input: { before: number | null; cardId?: number }; output: ConflictPage };
  orbitResolveConflict: { input: ConflictDecision; output: ConflictReceipt };
  orbitPause: { input: { paused?: boolean }; output: boolean | null };
  orbitUploadStatus: {
    input: { operationId: string };
    output: UploadStatus | null;
  };
  orbitLocalStatus: {
    input: Record<string, never>;
    output: OrbitSyncStatus | null;
  };
  reviewMediaReady: { input: { names: string[] }; output: boolean };
  orbitMediaConflictPage: {
    input: { before: number | null; name?: string };
    output: {
      entries: { cursor: number; name: string; previous: string | null; incoming: string | null }[];
      next: number | null;
    };
  };
  orbitMediaStatus: {
    input: Record<string, never>;
    output: {
      cursor: number;
      pending: number;
      conflicts: number;
      receiving: number;
      seedRemaining?: number;
    } | null;
  };
  orbitMediaStep: SyncCommands["orbitSyncStep"];
  orbitSyncStep: {
    input: { wait: boolean };
    // Both channels return the same page that the client scheduler consumes.
    // Keeping a second list of fields here can hide a new pause reason.
    output: (SyncPage & { reviewChanged?: boolean }) | null;
  };
  stopMediaSync: { input: { ticket: string }; output: void };
  signInToSync: {
    input: { profile: string; version: string; ticket: string; username: string; password: string };
    output: "signedIn" | "cancelled";
  };
  cancelSyncSignIn: { input: { ticket: string }; output: boolean };
  registerAnkiWeb: { input: Record<string, never>; output: void };
  saveSyncSettings: {
    input: { profile: string; version: string; settings: SyncSettings; fullSync: boolean };
    output: void;
  };
  disconnectSyncAccount: { input: { profile: string; version: string }; output: void };
}
