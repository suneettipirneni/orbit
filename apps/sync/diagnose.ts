// An offline support command. It uses no credential, decryption key,
// profile configuration or network connection. A caller can supply the
// numeric service status saved by the operator to measure cursor lag.
//
//    collection.anki2     outbox + saved file jobs ----+
//    orbit-media/         sealed media chunks ---------+-> numeric report
//    service report       optional positions ----------+
//
// Each database is sampled in a short read transaction. They can move
// independently during a handoff. Report jobs and chunks separately
// because one job can have many chunks, or briefly exist in both places.

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { syncDiagnostics, type RelaySample } from "../../packages/sync-client/src/index.ts";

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
  if (!statSync(path, { throwIfNoEntry: false })) return null;
  using db = open(path);
  return { cursor: cursor(db, "stream"), ...queue(db, "outbox") };
}

export function diagnose(profile: string, report?: RelaySample) {
  using db = open(join(profile, "collection.anki2"));
  const collection = { cursor: cursor(db, "orbit_stream"), ...queue(db, "orbit_outbox") };
  const savedFiles = queue(db, "orbit_media_jobs");
  const media = mediaSample(profile);
  return syncDiagnostics({ collection, savedFiles, media }, report);
}

if (import.meta.main) {
  const [, , profile, report, ...extra] = process.argv;
  if (!profile || extra.length) {
    console.error("Usage: node apps/sync/diagnose.ts PROFILE_DIRECTORY [SERVICE_REPORT.json]");
    process.exitCode = 1;
  } else {
    try {
      const sample = report ? JSON.parse(readFileSync(report, "utf8")) : undefined;
      if (report && (!sample?.collection || !sample.media)) throw Error();
      console.log(JSON.stringify(diagnose(profile, sample), null, 2));
    } catch {
      // Paths and parser error snippets may contain private information.
      console.error("Cannot read sync counters. Check the paired profile and service report.");
      process.exitCode = 1;
    }
  }
}
