import type { ImportCollection } from "./text-import.ts";
import type { BackupInventory, BackupDetails, BackupSettings } from "./backups.ts";

export interface MediaCheck {
  checked: number;
  missing: string[];
  missingNotes: number[];
  retained: number;
  awaitingReplay: boolean;
  /** A script or add-on filter in a live or recoverable card could reference any file. */
  scriptedMedia: boolean;
  unused: { id: string; name: string; size: number }[];
  haveTrash: boolean;
  report: string;
}
export interface EmptyCardGroup {
  noteId: number;
  title: string;
  cards: number[];
  allEmpty: boolean;
  templates: string[];
  noteType: string;
  totalCards: number;
}
export interface EmptyCardReport {
  rows: EmptyCardGroup[];
  ticket: string | null;
}

export interface EmptyCardReceipt {
  cards: number;
  notes: number;
  canUndo: boolean;
}

export interface DuplicateGroup {
  value: string;
  notes: number[];
}
export interface DatabaseCheck {
  checked: number;
  repairs: string[];
  summary: string;
}

export interface MaintenanceCommands {
  mediaCheck: { input: Record<string, never>; output: MediaCheck };
  trashUnused: { input: { ids: string[] }; output: MediaCheck };
  restoreMediaTrash: { input: Record<string, never>; output: MediaCheck };
  repairDatabase: { input: Record<string, never>; output: DatabaseCheck };
  deleteEmptyCards: { input: { ticket: string; keepNotes: boolean }; output: EmptyCardReceipt };
  undoEmptyCardCleanup: { input: { ticket: string }; output: null };
  emptyCardCheck: { input: Record<string, never>; output: EmptyCardReport };
  checkFields: { input: Record<string, never>; output: string[] };
  findDuplicates: { input: { field: string; query?: string }; output: DuplicateGroup[] };
  listBackups: { input: Record<string, never>; output: BackupInventory };
  createBackup: { input: Record<string, never>; output: boolean };
  saveBackupSettings: {
    input: { profile: string; previous: BackupSettings; settings: BackupSettings };
    output: null;
  };
  backupFolder: { input: Record<string, never>; output: null };
  backupLocation: { input: Record<string, never>; output: ImportCollection & { folder: string } };
  backupSummary: { input: ImportCollection; output: Omit<BackupInventory, "files"> };
  inspectBackup: { input: { id: string }; output: BackupDetails };
  restoreBackup: { input: { id: string }; output: { started: boolean } };
}
