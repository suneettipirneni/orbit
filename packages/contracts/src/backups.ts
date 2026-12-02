export interface BackupFile {
  id: string;
  name: string;
  modified: number;
  size: number;
}
export interface CollectionCounts {
  decks: number;
  notes: number;
  cards: number;
  reviews: number;
}
export interface BackupSettings {
  daily: number;
  weekly: number;
  monthly: number;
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
  files: BackupFile[];
  current: CollectionCounts;
  retention: BackupSettings;
}
export interface BackupDetails {
  counts: CollectionCounts;
  mediaFiles: number;
}
