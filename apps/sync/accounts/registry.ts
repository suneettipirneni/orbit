// The host binds a private relay directory to an immutable Better Auth user ID.
// Browsers can only select registered collections and existing grant IDs. They
// never supply a path, a collection key, a bearer credential or a user ID.
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function initialize(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orbit_collection (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES user(id),
      registry TEXT NOT NULL UNIQUE, name TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS orbit_user ON orbit_collection(userId);
    CREATE TABLE IF NOT EXISTS orbit_device (
      collection TEXT NOT NULL REFERENCES orbit_collection(id),
      grantHash TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', paused INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(collection, grantHash)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS orbit_approval (
      collection TEXT NOT NULL REFERENCES orbit_collection(id),
      grantHash TEXT NOT NULL,
      sessionId TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
      PRIMARY KEY(collection, grantHash)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS orbit_session ON orbit_approval(sessionId);
    CREATE VIEW IF NOT EXISTS orbit_active AS
      SELECT c.id, c.userId, a.grantHash, s.id AS sessionId, s.expiresAt
      FROM orbit_collection c JOIN orbit_approval a ON c.id=a.collection
      JOIN session s ON s.id=a.sessionId AND s.userId=c.userId
      WHERE julianday(s.expiresAt)>julianday('now');
  `);
}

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

type Account = { userId: string; sessionId: string };
type Collection = { id: string; registry: string; name: string };
type Grant = {
  hash: string;
  client: string;
  invitation: string | null;
  created: number;
  seen: number;
  status: "expired" | "paused" | "available";
};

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

export function collections(db: DatabaseSync, account: Account) {
  const rows = db
    .prepare("SELECT id,registry,name FROM orbit_collection WHERE userId=? ORDER BY name")
    .all(account.userId) as Collection[];
  const approval = db.prepare(
    "SELECT sessionId,expiresAt FROM orbit_active WHERE id=? AND userId=? AND grantHash=?",
  );
  const device = db.prepare(
    "SELECT name,paused FROM orbit_device WHERE collection=? AND grantHash=?",
  );
  return rows.map(({ id, name, registry }) => {
    let devices;
    try {
      devices = grants({ id, name, registry }, account.userId);
    } catch {
      return { id, name, unavailable: true, devices: [] };
    }
    return {
      id,
      name,
      devices: devices.map(({ hash, invitation, client, created, seen, status }) => {
        const active = approval.get(id, account.userId, invitation ?? hash);
        const details = device.get(id, invitation ?? hash);
        return {
          name: String(details?.name ?? ""),
          paused: !!details?.paused,
          created,
          id: hash.slice(0, 16),
          client,
          invitation: invitation?.slice(0, 16),
          seen,
          status,
          approved: !!active,
          here: active?.sessionId === account.sessionId,
          expiresAt: active ? String(active.expiresAt) : undefined,
        };
      }),
    };
  });
}

function lookup(db: DatabaseSync, account: Account, id: string, device: string) {
  const collection = db
    .prepare("SELECT id,registry,name FROM orbit_collection WHERE id=? AND userId=?")
    .get(id, account.userId) as Collection | undefined;
  if (!collection) return;
  return grants(collection, account.userId).find((g) => g.hash.slice(0, 16) === device);
}

export function renameDevice(
  db: DatabaseSync,
  account: Account,
  id: string,
  device: string,
  name: string,
) {
  const grant = lookup(db, account, id, device);
  if (!grant || !["ios", "desktop"].includes(grant.client)) return false;
  db.prepare(`INSERT INTO orbit_device(collection,grantHash,name) VALUES(?,?,?)
    ON CONFLICT(collection,grantHash) DO UPDATE SET name=excluded.name`).run(
    id,
    grant.invitation ?? grant.hash,
    name,
  );
  return true;
}

export function authorize(
  db: DatabaseSync,
  account: Account,
  id: string,
  device: string,
  enable: boolean,
) {
  const grant = lookup(db, account, id, device);
  if (!grant || (enable && grant.status !== "available")) return false;
  const hash = grant.invitation ?? grant.hash;
  if (enable) {
    const approved =
      db
        .prepare(`INSERT INTO orbit_approval
      SELECT ?,?,id FROM session WHERE id=? AND userId=? AND julianday(expiresAt)>julianday('now')
      ON CONFLICT(collection,grantHash) DO UPDATE SET sessionId=excluded.sessionId`)
        .run(id, hash, account.sessionId, account.userId).changes === 1;
    if (approved)
      db.prepare("UPDATE orbit_device SET paused=0 WHERE collection=? AND grantHash=?").run(
        id,
        hash,
      );
    return approved;
  }
  db.prepare("DELETE FROM orbit_approval WHERE collection=? AND grantHash=?").run(id, hash);
  db.prepare(`INSERT INTO orbit_device(collection,grantHash,paused) VALUES(?,?,1)
    ON CONFLICT(collection,grantHash) DO UPDATE SET paused=1`).run(id, hash);
  return true;
}
