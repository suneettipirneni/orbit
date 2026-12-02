import { DatabaseSync } from "node:sqlite";

export function withReadOnlyCollection<T>(path: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    return read(db);
  } finally {
    db.close();
  }
}
