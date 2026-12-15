import assert from "node:assert/strict";
import { once } from "node:events";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fixture } from "./fixture.ts";

// Give the device a real endpoint, accept its request, then leave it
// unanswered. Even after a timeout every retry hangs. Restart the Rust
// relay on that exact port only after inspecting the saved queue.
//
//   client  [rename, grade, undo, grade] -> terminate -> reopen
//   relay    [            never replies                  ] -> accept
//   Mac                                         check one grade -> rename
export async function studyFixture(t: TestContext) {
  const { mac, phone, connect, config, configFor, cleanup, startRelay } = fixture(t);
  let attempts = 0;
  let transfers = 0;
  const stalled = createServer((req) => {
    transfers++;
    if (req.url === "/v1/changes") attempts++;
  });
  stalled.listen(0, "127.0.0.1");
  await once(stalled, "listening");
  const address = stalled.address();
  assert(address && typeof address === "object");
  const close = async () => {
    if (!stalled.listening) return;
    const closed = once(stalled, "close");
    stalled.close();
    stalled.closeAllConnections();
    await closed;
  };
  cleanup.push(close);
  config.url = "http://127.0.0.1:" + address.port + "/v1/changes";
  let path: string;
  const peer = connect(mac);
  function check(db: { query(sql: string): unknown[][] }) {
    assert.deepEqual(db.query("SELECT name FROM decks WHERE id=1"), [["Planets"]]);
    assert.deepEqual(db.query("SELECT ease FROM revlog"), [[4]]);
    assert.deepEqual(db.query("SELECT reps FROM cards ORDER BY id"), [[1], [0], [0]]);
  }
  return {
    install(support = join(phone, "sandbox", "User 1")) {
      mkdirSync(support, { recursive: true });
      path = join(support, "collection.anki2");
      // The simulator uses Orbit's existing manually provisioned profile
      // format. The app never receives test commands or sees the Mac's credential.
      copyFileSync(join(phone, "collection.anki2"), path);
      writeFileSync(join(support, "orbit-sync.json"), JSON.stringify(configFor(phone)), {
        flag: "wx",
        mode: 0o600,
      });
      return path;
    },
    async stalled() {
      for (let n = 0; n < 100 && !attempts; n++) await sleep(50);
      assert(attempts > 0, "The sync client never contacted the stalled endpoint");
    },
    get transfers() {
      return transfers;
    },
    restart() {
      using db = new DatabaseSync(path, { readOnly: true });
      const query = (sql: string) =>
        db
          .prepare(sql)
          .all()
          .map((row) => Object.values(row));
      check({ query });
      assert.deepEqual(query("SELECT count(*) FROM orbit_outbox"), [[4]]);
      assert.deepEqual(query("SELECT cursor FROM orbit_stream"), [[0]]);
    },
    async reconnect() {
      await close();
      await startRelay(address.port);
      const deadline = Date.now() + 30000;
      while (peer.status().cursor < 4 && Date.now() < deadline) {
        await peer.step(false, AbortSignal.timeout(5000));
        if (peer.status().cursor < 4) await sleep(150);
      }
      assert.deepEqual(peer.status(), { pending: 0, cursor: 4, conflicts: 0 });
      check(peer.db);
      peer.db.invoke("RenameDeck", { deckId: 1, newName: "From Mac" });
      await peer.step(false, AbortSignal.timeout(5000));
      assert.deepEqual(peer.status(), { pending: 0, cursor: 5, conflicts: 0 });
    },
    verify() {
      using db = new DatabaseSync(path, { readOnly: true });
      assert.equal(db.prepare("SELECT count(*) AS n FROM orbit_outbox").get()?.n, 0);
      assert.equal(db.prepare("SELECT cursor FROM orbit_stream").get()?.cursor, 5);
      assert.equal(db.prepare("SELECT name FROM decks WHERE id=1").get()?.name, "From Mac");
    },
  };
}
