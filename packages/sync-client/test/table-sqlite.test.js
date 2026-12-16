import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSyncClient, defineTable } from "@orbit/sync-client";

// A real local database, with the same transaction boundary for a local
// edit and a peer replay. SQLite rolls the journal back with the write.
// Neither SQL caller needs to know which live views are on screen.
test("SQLite commits update live queries automatically, rollbacks stay invisible", async (t) => {
  const db = new DatabaseSync(":memory:");
  const client = createSyncClient();
  t.after(() => {
    client.dispose();
    db.close();
  });
  db.exec(`
    CREATE TABLE jobs(id INTEGER PRIMARY KEY, priority INTEGER NOT NULL);
    INSERT INTO jobs VALUES (1, 4), (2, 1);
    CREATE TEMP TABLE journal(id INTEGER, previous INTEGER, updated INTEGER);
    CREATE TEMP TRIGGER tracked AFTER UPDATE ON jobs BEGIN
      INSERT INTO journal VALUES (NEW.id, OLD.priority, NEW.priority);
    END;
  `);
  const listeners = new Set();
  let reads = 0;
  const jobs = defineTable({
    name: "jobs",
    primaryKey: "id",
    read() {
      reads++;
      return db.prepare("SELECT * FROM jobs").all();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  function transaction(sql) {
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    const changes = db
      .prepare("SELECT * FROM journal ORDER BY rowid")
      .all()
      .map((row) => ({
        before: { id: row.id, priority: row.previous },
        after: { id: row.id, priority: row.updated },
      }));
    db.exec("DELETE FROM journal");
    for (const listener of listeners) listener(changes);
  }

  const urgent = client.preload(jobs.where("priority", ">=", 3));
  const queue = client.preload(jobs.orderBy("priority", "desc"));
  await Promise.all([urgent.ready, queue.ready]);
  const ids = (view) => view.getSnapshot().map((row) => row.id);
  assert.deepEqual(ids(urgent), [1]);
  const original = queue.getSnapshot();
  await assert.rejects(
    client.mutate(
      transaction,
      "UPDATE jobs SET priority=5 WHERE id=2; UPDATE jobs SET priority=NULL WHERE id=1;",
    ),
    /NOT NULL/,
  );
  assert.equal(queue.getSnapshot(), original);
  await client.mutate(transaction, "UPDATE jobs SET priority=6 WHERE id=2");
  assert.deepEqual(ids(urgent), [1, 2]);
  assert.deepEqual(ids(queue), [2, 1]);

  // A remote apply bypasses client.mutate entirely.
  transaction("UPDATE jobs SET priority=0 WHERE id=2");
  assert.deepEqual(ids(urgent), [1]);
  assert.deepEqual(ids(queue), [1, 2]);
  assert.equal(reads, 2);
});
