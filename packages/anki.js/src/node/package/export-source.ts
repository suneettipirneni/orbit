import { lstat, open, rm } from "node:fs/promises";
import { backup, DatabaseSync } from "node:sqlite";

/** Supply a readable SQLite file, or have its owner create a private, closed snapshot. */
export type ExportSource =
  | { databasePath: string; createSnapshot?: never }
  | { createSnapshot: (destination: string) => Promise<void>; databasePath?: never };

export async function captureExportSource(source: ExportSource, destination: string) {
  if (source.createSnapshot) {
    await source.createSnapshot(destination);
    const file = await lstat(destination);
    if (!file.isFile() || file.nlink !== 1)
      throw Error("The export snapshot must be an independent database file.");
    for (const suffix of ["-wal", "-journal"]) {
      const journal = await lstat(destination + suffix).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (journal?.size) throw Error("Close the export snapshot before packaging it.");
    }
    return;
  }
  await snapshotAnkiDatabase(source.databasePath, destination);
}

/** Capture one committed SQLite view into a new, caller-owned file. */
export async function snapshotAnkiDatabase(source: string, destination: string) {
  const reserved = await open(destination, "wx", 0o600);
  await reserved.close();
  try {
    const db = new DatabaseSync(source, { readOnly: true, allowExtension: false });
    try {
      db.exec("PRAGMA trusted_schema=OFF; BEGIN");
      db.prepare("SELECT ver FROM col").get();
      await backup(db, destination);
    } finally {
      db.close();
    }
  } catch (error) {
    await rm(destination, { force: true });
    throw error;
  }
}
