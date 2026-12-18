import { stripReplicaFromSnapshot } from "@orbit/anki-core";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { captureExportSource, type ExportSource } from "./export-source.ts";
import { compactSnapshot } from "./compact-snapshot.ts";
import { downgradeSnapshot } from "./schema11.ts";
import { writePackageArchive, type ArchiveOptions } from "./write-archive.ts";

export type WriteCollectionPackageOptions = ExportSource & ArchiveOptions;

async function archiveDatabase(snapshot: string, legacy = false) {
  const db = new DatabaseSync(snapshot, { allowExtension: false });
  let version;
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    stripReplicaFromSnapshot(db);
    version = db.prepare("SELECT ver FROM col").get()?.ver;
  } finally {
    db.close();
  }
  if (!legacy || version === 11) return compactSnapshot(snapshot);
  if (version !== 18) throw Error("Legacy export requires Anki collection schema 11 or 18.");
  downgradeSnapshot(snapshot);
  return snapshot;
}

/** Archive one SQLite-consistent database snapshot and the flat collection media directory. */
export async function writeCollectionPackage(options: WriteCollectionPackageOptions) {
  const scratch = await mkdtemp(join(tmpdir(), "orbit-colpkg-write-"));
  const snapshot = join(scratch, "collection.sqlite");
  try {
    await captureExportSource(options, snapshot);
    const database = await archiveDatabase(snapshot, options.legacy);
    return await writePackageArchive(database, options);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
