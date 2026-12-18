import assert from "node:assert/strict";
import { type fixture } from "../fixture.ts";
import { assertSameRows, changedKeys, snapshot } from "./snapshot.ts";

type Group = ReturnType<typeof fixture>;
type Peer = ReturnType<Group["connect"]>;

// Each audit starts at a clean cursor and observes one command. A
// writer can touch the same row repeatedly before committing. Compare
// the net result with the journal's row keys, then verify the encrypted
// operation actually replays into those rows on an independent device.
//
//   clean copy --> command --> committed rows (before any server reply)
//       |                          |           |
//       |                 changed keys       expected values
//       |                          |           |
//       |                     shadow keys      |
//       +-------------------> relay replay --> peer values
//
// Comparing only after the author's echo would miss a bug where both
// copies lose the same edit. Keep the expected snapshot in memory.
export async function auditPair(group: Group) {
  group.config.url = (await group.startRelay()).url;
  const owner = group.connect(group.mac);
  const peer = group.connect(group.phone);
  const db = owner.db;
  db.invoke("OrbitSync", { action: "enable", key: group.config.key, observeLocal: true });
  async function drain(replica: Peer) {
    for (let page = 0; page < 64; page++) {
      const state = await replica.step(false, AbortSignal.timeout(5000));
      if (!state.more && !state.pending) return;
    }
    assert.fail("writer audit did not reach a stable cursor");
  }
  async function audit(action: () => void) {
    const before = snapshot(db);
    assertSameRows(before, snapshot(peer.db));
    action();
    const committed = snapshot(db);
    const keys = changedKeys(before, committed);
    assert(keys.length, "fixture must make an observable edit");
    assert.deepEqual(db.query("SELECT kind,k FROM orbit_touched"), [], "unsealed row changes");
    const captured = db
      .query("SELECT kind,k FROM orbit_shadow")
      .map(([kind, k]) => kind + ":" + k)
      .sort();
    assert.deepEqual(captured, keys);
    assert(owner.status().pending > 0);
    await drain(owner);
    await drain(peer);
    assert.equal(owner.status().conflicts, 0);
    assert.deepEqual(peer.status(), owner.status());
    for (const replica of [owner, peer]) {
      assert.deepEqual(replica.db.query("SELECT k FROM orbit_shadow"), []);
      assert.deepEqual(replica.db.query("SELECT k FROM orbit_touched"), []);
      assertSameRows(committed, snapshot(replica.db));
    }
    return keys;
  }
  // For commands that do not depend on an existing undo stack, fail
  // the next enqueue and repeat the same user action on a clean journal.
  // DDL clears Anki history, so menu tests arm their own trigger earlier.
  async function auditRetry(action: () => void) {
    const before = snapshot(db);
    db.query(`CREATE TEMP TRIGGER fail_capture BEFORE INSERT ON orbit_outbox
      BEGIN SELECT RAISE(ABORT,'journal failed'); END`);
    try {
      assert.throws(action, /journal failed/);
    } finally {
      db.query("DROP TRIGGER fail_capture");
    }
    assert.deepEqual(snapshot(db), before);
    for (const table of ["orbit_outbox", "orbit_touched", "orbit_shadow"])
      assert.deepEqual(db.query("SELECT 1 FROM " + table), []);
    return audit(action);
  }
  return { db, owner, peer, audit, auditRetry };
}
