import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { snapshotAnkiDatabase } from "./export-source.ts";
import { enableSnapshotMetadataScans } from "./snapshot-collation.ts";
import { Proto } from "./schema-protobuf.ts";

/** All metadata reads see one committed version, including changes still in the WAL. */
export async function withAnkiMetadataSnapshot<T>(
  path: string,
  scratch: string,
  read: (db: DatabaseSync) => T,
) {
  const folder = await mkdtemp(join(scratch, "metadata-"));
  const snapshot = join(folder, "collection.sqlite");
  try {
    await snapshotAnkiDatabase(path, snapshot);
    const db = new DatabaseSync(snapshot, { allowExtension: false });
    try {
      db.exec("PRAGMA trusted_schema=OFF; BEGIN");
      enableSnapshotMetadataScans(db);
      db.exec("PRAGMA query_only=ON");
      return await read(db);
    } finally {
      db.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export function isFilteredDeckKind(kind: Uint8Array) {
  return new Proto(kind).has(2);
}
