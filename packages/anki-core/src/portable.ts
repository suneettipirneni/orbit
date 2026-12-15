import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

// A partial restore can leave private tables without orbit_stream. Test
// the whole reserved namespace before and after applying the shared SQL.
// Keep the list explicit so a new table needs an export policy decision.
export function stripReplicaFromSnapshot(snapshot: DatabaseSync) {
  const privateObject = snapshot.prepare(
    "SELECT 1 FROM main.sqlite_schema WHERE name GLOB 'orbit_*' LIMIT 1",
  );
  if (!privateObject.get()) return;
  snapshot.exec(readFileSync(new URL("./strip-replica.sql", import.meta.url), "utf8"));
  if (privateObject.get()) throw Error("Unrecognized Orbit data in collection. Export stopped.");
}
