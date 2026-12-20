import type { ConflictPage } from "./study-conflicts.ts";
import type {
  AttachmentPage,
  ConflictDecision,
  ConflictReceipt,
  SyncPage,
  UploadStatus,
  SyncRecovery,
} from "@orbit/sync-client";

// Scope tells views what to reread. Upload tells the session whether
// the command also appended a change to the durable outgoing journal.
export interface CommitNotice {
  /** Which views need to reread after the commit. */
  scope: "review" | "workspace";
  /** Whether the write appended to the outgoing journal. */
  upload: boolean;
  /** Tables affected by the commit, when the writer can identify them. */
  tables?: string[];
}

export interface SyncSettings {
  /** Allow synchronization to start automatically. */
  automatic: boolean;
  /** Include attachments in synchronization. */
  mediaEnabled: boolean;
  /** Minutes between scheduled sync attempts. */
  periodicMinutes: number;
  /** Server address used for synchronization. */
  endpoint: string;
  /** Seconds to wait before abandoning a request. */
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
  /** Position in the ordered change stream. */
  cursor: number;
  /** Number of changes waiting to sync. */
  pending: number;
  /** Number of unresolved changes. */
  conflicts: number;
  /** Whether the client is currently offline. */
  offline: boolean;
  /** Time of the most recent synchronization. */
  lastSync: number;
}

export interface SyncOverview extends SyncSettings {
  /** Which service can exchange this collection. Pausing keeps the same mode. */
  mode: "local" | "anki" | "orbit";
  /** Orbit synchronization state for this profile. */
  orbit?: OrbitSyncStatus;
  /** Whether the profile has an authenticated session. */
  signedIn: boolean;
  /** Account associated with the current session. */
  account: string;
  /** Server selected for this account. */
  server: string;
  /** Version of the saved settings used for this request. */
  settingsVersion: string;
  /** Time of the most recent synchronization. */
  lastSync: number;
  /** Number of cards in the current scope. */
  cards: number;
  /** Number of notes in the current scope. */
  notes: number;
  /** Number of decks in the current scope. */
  decks: number;
}

export interface SyncActivity {
  /** Orbit synchronization state for this profile. */
  orbit?: OrbitSyncStatus;
  /** Whether a collection transfer is in progress. */
  collectionActive: boolean;
  /** Whether an attachment transfer is running. */
  mediaActive: boolean;
  /** Handle for the current attachment transfer. */
  mediaTicket: string | null;
  /** Whether cancellation of a media transfer is pending. */
  mediaStopping: boolean;
  /** Recent attachment transfer events. */
  mediaLog: { id: number; run: string | null; at: number; message: string }[];
  /** Handlers shared by the rendered rows. */
  events: { at: number; source: "Collection" | "Media"; message: string }[];
}
export type FullSyncDirection = "upload" | "download";

export interface CollectionTransfer {
  /** Current stage of the operation. */
  phase: "sync" | "upload" | "download" | "media";
  /** Current progress or outcome. */
  status: string;
  /** Amount of data transferred so far. */
  transferred: number;
  /** Total number of matching items. */
  total: number;
  /** Whether a stop request is awaiting confirmation. */
  stopping: boolean;
  /** Totals grouped by category. */
  counts: { added: [string, string]; removed: [string, string] } | null;
}

export interface SyncCommands {
  /** Check sync status. */
  checkSyncStatus: {
    input: Record<string, never>;
    output: { status: "Up to date" | "Changes to sync" | "Full sync required"; checked: number };
  };
  /** Request sync overview. */
  syncOverview: { input: Record<string, never>; output: SyncOverview };
  /** Request sync activity. */
  syncActivity: { input: Record<string, never>; output: SyncActivity };
  /** Request orbit conflict page. */
  orbitConflictPage: { input: { before: number | null; cardId?: number }; output: ConflictPage };
  /** Request orbit resolve conflict. */
  orbitResolveConflict: { input: ConflictDecision; output: ConflictReceipt };
  /** Request orbit pause. */
  orbitPause: { input: { paused?: boolean }; output: boolean | null };
  /** Request orbit upload status. */
  orbitUploadStatus: {
    input: { operationId: string };
    output: UploadStatus | null;
  };
  /** Request orbit local status. */
  orbitLocalStatus: {
    input: Record<string, never>;
    output: OrbitSyncStatus | null;
  };
  /** Request review media ready. */
  reviewMediaReady: { input: { names: string[] }; output: boolean };
  /** Request orbit media conflict page. */
  orbitMediaConflictPage: {
    input: { before: number | null; name?: string };
    output: AttachmentPage;
  };
  /** Request orbit media status. */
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
  /** Request orbit media step. */
  orbitMediaStep: SyncCommands["orbitSyncStep"];
  /** Request orbit sync step. */
  orbitSyncStep: {
    input: { wait: boolean };
    // Both channels return the same page that the client scheduler consumes.
    // Keeping a second list of fields here can hide a new pause reason.
    output: (SyncPage & { reviewChanged?: boolean }) | null;
  };
  /** Stop media sync. */
  stopMediaSync: { input: { ticket: string }; output: void };
  /** Sign in to sync. */
  signInToSync: {
    input: { profile: string; version: string; ticket: string; username: string; password: string };
    output: "signedIn" | "cancelled";
  };
  /** Cancel sync sign in. */
  cancelSyncSignIn: { input: { ticket: string }; output: boolean };
  /** Register AnkiWeb. */
  registerAnkiWeb: { input: Record<string, never>; output: void };
  /** Save sync settings. */
  saveSyncSettings: {
    input: { profile: string; version: string; settings: SyncSettings; fullSync: boolean };
    output: void;
  };
  /** Disconnect sync account. */
  disconnectSyncAccount: { input: { profile: string; version: string }; output: void };
}
