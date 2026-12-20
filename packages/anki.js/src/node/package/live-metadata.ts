import { DatabaseSync } from "node:sqlite";
import { withAnkiMetadataSnapshot } from "./read-metadata.ts";
import { hasUnicaseExtension, loadUnicase } from "./unicase.ts";

/** Read a committed metadata view, including Anki's WITHOUT ROWID registries. */
export async function withAnkiMetadataRead<T>(
  path: string,
  scratch: string,
  read: (db: DatabaseSync) => T,
) {
  if (!hasUnicaseExtension()) return withAnkiMetadataSnapshot(path, scratch, read);
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: true });
  try {
    // Load only our packaged comparator, before preparing any collection SQL.
    loadUnicase(db);
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN");
    return await read(db);
  } finally {
    db.close();
  }
}
