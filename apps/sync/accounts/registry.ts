// The host binds a private relay directory to an immutable Better Auth user ID.
// Browsers can only select registered collections and existing grant IDs. They
// never supply a path, a collection key, a bearer credential or a user ID.
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { registry, type Collection, type Grant } from "./approvals.ts";
export { initialize } from "./approvals.ts";
// Run on the host with this relay stopped. Commit the marker first. An
// interruption can leave a locked relay, never a registered but open one.
// Repeating with the same user repairs an interrupted or relocated binding.
export function bind(db: DatabaseSync, directory: string, userId: string, name: string) {
  if (!name.trim() || name.length > 80) throw Error("Choose a collection name of 1–80 characters.");
  if (!db.prepare("SELECT 1 FROM user WHERE id=?").get(userId)) throw Error("Unknown account ID.");
  const registry = realpathSync(join(directory, "access.sqlite"));
  using access = new DatabaseSync(registry);
  access.exec("PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE");
  const table = access
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='grants'")
    .get()
    ? "grants"
    : "bootstrap";
  if (!access.prepare(`SELECT 1 FROM ${table} WHERE role='owner'`).get())
    throw Error("Expected a per-device Orbit relay.");
  access.exec(`CREATE TABLE IF NOT EXISTS orbit_binding(
    singleton INTEGER PRIMARY KEY CHECK(singleton=1), id TEXT NOT NULL, userId TEXT NOT NULL
  ) STRICT`);
  access.prepare("INSERT OR IGNORE INTO orbit_binding VALUES(1,?,?)").run(randomUUID(), userId);
  const row = access.prepare("SELECT id FROM orbit_binding WHERE userId=?").get(userId);
  if (!row) throw Error("This relay belongs to another account.");
  access.exec("COMMIT");
  const result = db
    .prepare(`INSERT INTO orbit_collection VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET registry=excluded.registry, name=excluded.name
    WHERE userId=excluded.userId`)
    .run(row.id, userId, registry, name.trim());
  if (!result.changes) throw Error("Conflicting account binding.");
  return row.id;
}

// Approval follows the one-use invitation to exactly the device which
// claimed it, including a retry after a lost claim response.
function grants(collection: Collection, userId: string) {
  using access = new DatabaseSync(collection.registry, { readOnly: true });
  access.exec("PRAGMA trusted_schema=OFF");
  if (
    !access
      .prepare("SELECT 1 FROM orbit_binding WHERE id=? AND userId=?")
      .get(collection.id, userId)
  )
    throw Error("Wrong relay registry.");
  return access
    .prepare(`
    SELECT g.verifier AS hash,g.client,i.verifier AS invitation,g.created,g.seen,
    CASE WHEN g.role='invite' AND g.seen<=unixepoch()-86400 THEN 'expired'
         WHEN g.role='device' AND g.seen<=unixepoch()-2592000 THEN 'paused'
         ELSE 'available' END AS status
    FROM grants g LEFT JOIN grants i ON i.claimed=g.verifier AND i.role='invite'
    WHERE g.revoked IS NULL AND g.claimed IS NULL ORDER BY g.created,g.rowid
  `)
    .all() as Grant[];
}

export function localRegistry(db: DatabaseSync) {
  return registry(db, grants);
}
