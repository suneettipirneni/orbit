import type { CoreCollection } from "@orbit/anki.js";
import { validBackupSettings, type BackupSettings, type Commands } from "@orbit/contracts";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

interface Limits {
  /** Number of daily backups to retain. */
  daily: number;
  /** Number of weekly backups to retain. */
  weekly: number;
  /** Number of monthly backups to retain. */
  monthly: number;
  /** Minimum minutes between automatic backups. */
  minimumIntervalMins: number;
}
function preferences(core: CoreCollection) {
  return core.invoke<{ backups: Limits }>("GetPreferences");
}
const keys = {
  daily: "daily",
  weekly: "weekly",
  monthly: "monthly",
  minimumMinutes: "minimumIntervalMins",
} as const;

export function backupFolder(core: CoreCollection) {
  const folder = join(dirname(core.databasePath), "backups");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  return folder;
}

export function createBackup(core: CoreCollection) {
  return core.invoke<{ val: boolean }>("CreateBackup", {
    backupFolder: backupFolder(core),
    force: true,
    waitForCompletion: true,
  }).val;
}

export function backupSummary(core: CoreCollection): Commands["backupSummary"]["output"] {
  const [[decks, notes, cards, reviews]] = core.query(
    "SELECT (SELECT count(*) FROM decks), (SELECT count(*) FROM notes), (SELECT count(*) FROM cards), (SELECT count(*) FROM revlog WHERE ease>0)",
  );
  const { daily, weekly, monthly, minimumIntervalMins } = preferences(core).backups;
  return {
    current: {
      decks: Number(decks),
      notes: Number(notes),
      cards: Number(cards),
      reviews: Number(reviews),
    },
    retention: { daily, weekly, monthly, minimumMinutes: minimumIntervalMins },
  };
}

export function saveBackupSettings(
  core: CoreCollection,
  previous: BackupSettings,
  settings: BackupSettings,
) {
  if (!validBackupSettings(settings) || !validBackupSettings(previous))
    throw Error("Invalid backup setting.");
  const prefs = preferences(core);
  for (const key of Object.keys(keys) as (keyof BackupSettings)[]) {
    if (settings[key] === previous[key]) continue;
    const field = keys[key];
    if (prefs.backups[field] !== previous[key] && prefs.backups[field] !== settings[key])
      throw Error("Backup settings changed. Reopen the dialog to load the current values.");
    prefs.backups[field] = settings[key];
  }
  core.invoke("SetPreferences", prefs);
  return null;
}
