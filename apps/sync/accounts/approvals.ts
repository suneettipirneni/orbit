// Both hosts have SQLite. The native host opens one separate grant file per
// collection, while the Worker reads grants in its own Durable Object.
export interface Store {
  /** Executes a SQL statement against the store. */
  exec(sql: string): void;
  /** Prepares a reusable SQL statement. */
  prepare(sql: string): {
    all(...values: string[]): Record<string, unknown>[];
    get(...values: string[]): Record<string, unknown> | undefined;
    run(...values: string[]): { changes: number | bigint };
  };
}

export function initialize(db: Store) {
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

export type Account = { userId: string; sessionId: string };
export type Collection = { id: string; registry: string; name: string };
export type Grant = {
  hash: string;
  client: string;
  invitation: string | null;
  created: number;
  seen: number;
  status: "expired" | "paused" | "available";
};

export function registry(
  db: Store,
  grants: (collection: Collection, userId: string) => Grant[] | Promise<Grant[]>,
) {
  async function collections(account: Account) {
    const rows = db
      .prepare("SELECT id,registry,name FROM orbit_collection WHERE userId=? ORDER BY name")
      .all(account.userId) as Collection[];
    const approval = db.prepare(
      "SELECT sessionId,expiresAt FROM orbit_active WHERE id=? AND userId=? AND grantHash=?",
    );
    const device = db.prepare(
      "SELECT name,paused FROM orbit_device WHERE collection=? AND grantHash=?",
    );
    return Promise.all(
      rows.map(async ({ id, name, registry }) => {
        let devices;
        try {
          devices = await grants({ id, name, registry }, account.userId);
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
      }),
    );
  }

  async function lookup(account: Account, id: string, device: string) {
    const collection = db
      .prepare("SELECT id,registry,name FROM orbit_collection WHERE id=? AND userId=?")
      .get(id, account.userId) as Collection | undefined;
    if (!collection) return;
    return (await grants(collection, account.userId)).find((g) => g.hash.slice(0, 16) === device);
  }

  async function renameDevice(account: Account, id: string, device: string, name: string) {
    const grant = await lookup(account, id, device);
    if (!grant || !["ios", "desktop"].includes(grant.client)) return false;
    db.prepare(`INSERT INTO orbit_device(collection,grantHash,name) VALUES(?,?,?)
    ON CONFLICT(collection,grantHash) DO UPDATE SET name=excluded.name`).run(
      id,
      grant.invitation ?? grant.hash,
      name,
    );
    return true;
  }

  async function authorize(account: Account, id: string, device: string, enable: boolean) {
    const grant = await lookup(account, id, device);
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

  return { collections, authorize, renameDevice };
}
