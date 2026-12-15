import assert from "node:assert/strict";
import test from "node:test";
import { fixture, grade } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";

test("a direct SQL edit survives restart as its own upload before a later grade", async (t) => {
  const group = fixture(t);
  group.config.url = (await group.startRelay()).url;
  const author = group.connect(group.mac);
  const peer = group.connect(group.phone);
  const [[cid]] = author.db.query("SELECT min(id) FROM cards");
  // A query can return rows and still write. The native bridge must
  // distinguish these from a read without guessing from the first word.
  const updated = author.db.query(
    "WITH chosen AS (SELECT min(id) FROM cards) UPDATE cards SET flags=3 WHERE id IN chosen RETURNING id",
  );
  assert.deepEqual(updated, [[cid]]);
  author.db.close();
  const reopened = group.connect(group.mac);
  assert.equal(reopened.status().pending, 1);
  grade(reopened.db, "easy");
  const { changes } = await reopened.exchange(AbortSignal.timeout(5000));
  assert.equal(changes.length, 2);
  peer.apply(1, changes[0]);
  assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=?", [cid]), [[3]]);
  assert.deepEqual(peer.db.query("SELECT id FROM revlog"), []);
  peer.apply(2, changes[1]);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
});

test("an outbox failure rolls back every row of a direct statement", async (t) => {
  const { db, audit, owner } = await auditPair(fixture(t));
  const original = snapshot(db);
  db.query(
    "CREATE TEMP TRIGGER reject_sql BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  const change = () => db.query("UPDATE cards SET flags=4");
  assert.throws(change, /disk full/);
  db.query("DROP TRIGGER reject_sql");
  assert.deepEqual(snapshot(db), original);
  assert.deepEqual(db.query("SELECT * FROM orbit_touched"), []);
  assert.equal(owner.status().pending, 0);
  await audit(change);
});

test("an outer rollback removes the inner write, packet and live query hints", async (t) => {
  const { db, owner } = await auditPair(fixture(t));
  const before = snapshot(db);
  db.query("BEGIN");
  db.query("UPDATE cards SET flags=2");
  assert.equal(owner.status().pending, 1);
  db.query("ROLLBACK");
  assert.deepEqual(snapshot(db), before);
  assert.equal(owner.status().pending, 0);
  assert.deepEqual(db.query("SELECT * FROM orbit_shadow"), []);
  assert.deepEqual(db.invoke("OrbitSync", { action: "takeLocalChanges" }), []);
});

test("a key crossing the config allowlist never sends the private side", async (t) => {
  const { db, peer, audit } = await auditPair(fixture(t));
  // Use a valid boolean on both sides. Only the name determines whether
  // it is a local editor option or a shared scheduling preference.
  db.query(
    "INSERT INTO config(key,usn,mtime_secs,val) VALUES('privateSetting',-1,0,CAST('true' AS BLOB))",
  );
  await audit(() => db.query("UPDATE OR REPLACE config SET key='fsrs' WHERE key='privateSetting'"));
  await audit(() => db.query("UPDATE config SET key='privateSetting' WHERE key='fsrs'"));
  assert.deepEqual(peer.db.query("SELECT key FROM config WHERE key='privateSetting'"), []);
});

test("a deck assigned an ID by SQLite reaches the peer under its committed key", async (t) => {
  const { db, auditRetry } = await auditPair(fixture(t));
  await auditRetry(() =>
    db.query(
      "INSERT INTO decks(name,mtime_secs,usn,common,kind) SELECT 'Assigned',mtime_secs,-1,common,kind FROM decks WHERE id=1",
    ),
  );
});

test("replacing a deck by unique name retires the previous ID on the peer", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  await audit(() =>
    db.query(
      "INSERT INTO decks SELECT 756,'Previous',mtime_secs,-1,common,kind FROM decks WHERE id=1",
    ),
  );
  await audit(() =>
    db.query(
      "INSERT OR REPLACE INTO decks SELECT 757,'Previous',mtime_secs,-1,common,kind FROM decks WHERE id=1",
    ),
  );
});

test("a case-insensitive deck collision distinguishes an ignored write from replacement", async (t) => {
  const { db, owner, audit, auditRetry } = await auditPair(fixture(t));
  await audit(() =>
    db.query(
      "INSERT INTO decks SELECT 758,'Alpha',mtime_secs,-1,common,kind FROM decks WHERE id=1 UNION ALL SELECT 759,'Beta',mtime_secs,-1,common,kind FROM decks WHERE id=1",
    ),
  );
  db.query("UPDATE OR IGNORE decks SET name='BETA' WHERE id=758");
  assert.equal(owner.status().pending, 0);
  assert.deepEqual(db.query("SELECT * FROM orbit_touched"), []);
  await auditRetry(() => db.query("UPDATE OR REPLACE decks SET name='BETA' WHERE id=758"));
});
