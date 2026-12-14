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
    // The private copy may contain encrypted changes and plaintext pre-images
    // for unacknowledged edits. Never ship these in a portable collection.
    if (
      db.prepare("SELECT 1 FROM sqlite_schema WHERE name='orbit_stream' AND type='table'").get()
    ) {
      db.exec(`PRAGMA secure_delete=ON;
        DROP TABLE IF EXISTS orbit_sets;
        DROP TABLE IF EXISTS orbit_set_cards;
        DROP TABLE IF EXISTS orbit_set_imports;
        DROP TABLE IF EXISTS orbit_stream;
        DROP TABLE IF EXISTS orbit_checkpoint;
        DROP TABLE IF EXISTS orbit_outbox;
        DROP TABLE IF EXISTS orbit_media_jobs;
        DROP TABLE IF EXISTS orbit_fragments;
        DROP TABLE IF EXISTS orbit_versions;
        DROP TABLE IF EXISTS orbit_proposals;
        DROP TABLE IF EXISTS orbit_shadow;
        DROP TABLE IF EXISTS orbit_conflicts;
        DROP TABLE IF EXISTS orbit_resolutions;
        DROP TABLE IF EXISTS orbit_review_heads;
        DROP TABLE IF EXISTS orbit_review_slots;
        DROP TABLE IF EXISTS orbit_grade_commands;
        DROP TABLE IF EXISTS orbit_edit_commands;
        DROP TABLE IF EXISTS orbit_large_reviews;
        DROP TABLE IF EXISTS orbit_review_links;
        DROP TABLE IF EXISTS orbit_conflict_cards;
        DROP TABLE IF EXISTS orbit_review_restores;
        DROP TABLE IF EXISTS orbit_decisions;
        DROP TABLE IF EXISTS orbit_received;`);
    }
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
