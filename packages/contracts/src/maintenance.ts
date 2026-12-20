import type { ImportCollection } from "./text-import.ts";
import type { BackupInventory, BackupDetails, BackupSettings } from "./backups.ts";

export interface MediaCheck {
  /** Number of items checked. */
  checked: number;
  /** References that could not be resolved. */
  missing: string[];
  /** Notes that reference unavailable media. */
  missingNotes: number[];
  /** Earlier values still available for recovery. */
  retained: number;
  /** Files whose changes have yet to reach the local collection. */
  awaitingReplay: boolean;
  /** A script or add-on filter in a live or recoverable card could reference any file. */
  scriptedMedia: boolean;
  /** Files that have no matching references in the collection. */
  unused: { id: string; name: string; size: number }[];
  /** Whether there are deleted media files available to restore. */
  haveTrash: boolean;
  /** Details returned by the latest check. */
  report: string;
}
export interface EmptyCardGroup {
  /** Identifier of the underlying note. */
  noteId: number;
  /** Heading shown to the user. */
  title: string;
  /** Card identifiers in the selected scope. */
  cards: number[];
  /** Whether every card generated from this note is empty. */
  allEmpty: boolean;
  /** Templates included in this empty card group. */
  templates: string[];
  /** Name of the note type used for these fields. */
  noteType: string;
  /** Number of cards associated with this entry. */
  totalCards: number;
}
export interface EmptyCardReport {
  /** Rows in display order. */
  rows: EmptyCardGroup[];
  /** Opaque handle tying the request to its prepared state. */
  ticket: string | null;
}

export interface EmptyCardReceipt {
  /** Number of cards in the current scope. */
  cards: number;
  /** Number of notes in the current scope. */
  notes: number;
  /** Whether this change can still be reversed. */
  canUndo: boolean;
}

export interface DuplicateGroup {
  /** Value associated with this duplicate group. */
  value: string;
  /** Notes included in this duplicate group. */
  notes: number[];
}
export interface DatabaseCheck {
  /** Number of items checked. */
  checked: number;
  /** Corrections made by the database check. */
  repairs: string[];
  /** Concise description of the outcome. */
  summary: string;
}

export interface MaintenanceCommands {
  /** Request media check. */
  mediaCheck: { input: Record<string, never>; output: MediaCheck };
  /** Trash unused. */
  trashUnused: { input: { ids: string[] }; output: MediaCheck };
  /** Restore media trash. */
  restoreMediaTrash: { input: Record<string, never>; output: MediaCheck };
  /** Repair database. */
  repairDatabase: { input: Record<string, never>; output: DatabaseCheck };
  /** Delete empty cards. */
  deleteEmptyCards: { input: { ticket: string; keepNotes: boolean }; output: EmptyCardReceipt };
  /** Undo empty card cleanup. */
  undoEmptyCardCleanup: { input: { ticket: string }; output: null };
  /** Empty card check. */
  emptyCardCheck: { input: Record<string, never>; output: EmptyCardReport };
  /** Check fields. */
  checkFields: { input: Record<string, never>; output: string[] };
  /** Find duplicates. */
  findDuplicates: { input: { field: string; query?: string }; output: DuplicateGroup[] };
  /** List backups. */
  listBackups: { input: Record<string, never>; output: BackupInventory };
  /** Create backup. */
  createBackup: { input: Record<string, never>; output: boolean };
  /** Save backup settings. */
  saveBackupSettings: {
    input: { profile: string; previous: BackupSettings; settings: BackupSettings };
    output: null;
  };
  /** Request backup folder. */
  backupFolder: { input: Record<string, never>; output: null };
  /** Request backup location. */
  backupLocation: { input: Record<string, never>; output: ImportCollection & { folder: string } };
  /** Request backup summary. */
  backupSummary: { input: ImportCollection; output: Omit<BackupInventory, "files"> };
  /** Inspect backup. */
  inspectBackup: { input: { id: string }; output: BackupDetails };
  /** Restore backup. */
  restoreBackup: { input: { id: string }; output: { started: boolean } };
}
