// Each database is sampled in a short read transaction. They can move
// independently during a handoff. Report jobs and chunks separately
// because one job can have many chunks, or briefly exist in both places.

import { statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function open(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
  return db;
}

function queue(db: DatabaseSync, table: "orbit_outbox" | "orbit_media_jobs" | "outbox") {
  // A database from an earlier release needs to be readable before
  // migration. Counting only rows with known times would hide old work.
  const timed = db.prepare("SELECT 1 FROM pragma_table_info(?) WHERE name='queued_at'").get(table);
  const oldest = timed ? "CASE WHEN count(*)=count(queued_at) THEN min(queued_at) END" : "NULL";
  const row = db
    .prepare(`SELECT count(*) AS pending, ${oldest} AS oldestQueuedAt FROM ${table}`)
    .get()!;
  return { pending: row.pending as number, oldestQueuedAt: row.oldestQueuedAt as number | null };
}

function cursor(db: DatabaseSync, table: "orbit_stream" | "stream") {
  return db.prepare(`SELECT cursor FROM ${table} WHERE singleton=1`).get()!.cursor as number;
}

function mediaSample(profile: string) {
  const path = join(profile, "orbit-media", "state.sqlite");
  if (!statSync(path, { throwIfNoEntry: false })) {
    // A never-opened journal has no cursor yet. A missing previously
    // initialized journal could have unsent chunks. Reporting the same
    // null in that case would hide a recovery problem from the operator.
    if (statSync(join(profile, "orbit-media", "journal.initialized"), { throwIfNoEntry: false }))
      throw Error("Incomplete attachment journal. Restore the original orbit-media folder.");
    return null;
  }
  using db = open(path);
  return { cursor: cursor(db, "stream"), ...queue(db, "outbox") };
}

export function readReplicaSample(profile: string) {
  using db = open(join(profile, "collection.anki2"));
  const collection = { cursor: cursor(db, "orbit_stream"), ...queue(db, "orbit_outbox") };
  const savedFiles = queue(db, "orbit_media_jobs");
  const media = mediaSample(profile);
  return { collection, savedFiles, media };
}
