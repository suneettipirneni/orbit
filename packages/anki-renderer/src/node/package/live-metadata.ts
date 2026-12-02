import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { withAnkiMetadataSnapshot } from "./read-metadata.ts";

const extension = fileURLToPath(
  new URL(`../../../dist/orbit-unicase-${process.arch}.dylib`, import.meta.url),
);

/** Read a committed metadata view, including Anki's WITHOUT ROWID registries. */
export async function withAnkiMetadataRead<T>(
  path: string,
  scratch: string,
  read: (db: DatabaseSync) => T,
) {
  if (process.platform !== "darwin" || !existsSync(extension))
    return withAnkiMetadataSnapshot(path, scratch, read);
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: true });
  try {
    // Load only our packaged comparator, before preparing any collection SQL.
    db.loadExtension(extension, "sqlite3_orbitunicase_init");
    db.enableLoadExtension(false);
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
    return await read(db);
  } finally {
    db.close();
  }
}
