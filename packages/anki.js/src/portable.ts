import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

// A partial restore can leave private tables without orbit_stream. Test
// the whole reserved namespace before and after applying the shared SQL.
// Keep the list explicit so a new table needs an export policy decision.
export function containsReplicaData(snapshot: DatabaseSync) {
  return !!snapshot
    .prepare("SELECT 1 FROM main.sqlite_schema WHERE name GLOB 'orbit_*' LIMIT 1")
    .get();
}

export function stripReplicaFromSnapshot(snapshot: DatabaseSync) {
  if (!containsReplicaData(snapshot)) return;
  snapshot.exec(
    readFileSync(new URL(import.meta.resolve("@orbit/anki-core/strip-replica.sql")), "utf8"),
  );
  if (containsReplicaData(snapshot))
    throw Error("Unrecognized Orbit data in collection. Export stopped.");
}
