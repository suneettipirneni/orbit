export interface BackupFile {
  /** Identifier for this backup file. */
  id: string;
  /** File name within the selected source. */
  name: string;
  /** Last modification time. */
  modified: number;
  /** File size in bytes. */
  size: number;
}
export interface CollectionCounts {
  /** Number of decks in the current scope. */
  decks: number;
  /** Number of notes in the current scope. */
  notes: number;
  /** Number of cards in the current scope. */
  cards: number;
  /** Number of reviews in the current scope. */
  reviews: number;
}
export interface BackupSettings {
  /** Number of daily backups to retain. */
  daily: number;
  /** Number of weekly backups to retain. */
  weekly: number;
  /** Number of monthly backups to retain. */
  monthly: number;
  /** Minimum minutes between automatic backups. */
  minimumMinutes: number;
}

export const backupSettingMinimum = { daily: 0, weekly: 0, monthly: 0, minimumMinutes: 5 } as const;
export const backupSettingMaximum = 9999;

export function validBackupSettings(value: unknown): value is BackupSettings {
  if (!value || typeof value !== "object") return false;
  const fields = value as Record<string, unknown>;
  return Object.entries(backupSettingMinimum).every(([key, min]) => {
    const n = fields[key];
    return typeof n === "number" && Number.isInteger(n) && n >= min && n <= backupSettingMaximum;
  });
}

export interface BackupInventory {
  /** Files included in the current scope. */
  files: BackupFile[];
  /** Value in effect when this snapshot was taken. */
  current: CollectionCounts;
  /** Policy used to keep historical copies. */
  retention: BackupSettings;
}
export interface BackupDetails {
  /** Totals grouped by category. */
  counts: CollectionCounts;
  /** Number of media files in the current scope. */
  mediaFiles: number;
}
