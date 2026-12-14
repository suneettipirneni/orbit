import assert from "node:assert/strict";
import test from "node:test";
import { fixture, grade } from "./fixture.ts";
import { editBacklog } from "./backlog-fixture.ts";
import { createRelayAdapter } from "../../../packages/sync-client/src/index.ts";

const signal = () => AbortSignal.timeout(5000);

test("a lost pipelined grade receipt survives restart without adding a second review", async (t) => {
  const { mac, phone, config, configFor, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  const reader = connect(phone);
  const verify = editBacklog(author.db, 180);
  grade(author.db, "easy", 1000);
  const requests: number[] = [];
  const client = createRelayAdapter({
    ...configFor(mac),
    store: author,
    uploadAhead: true,
    async fetch(url, init) {
      const { cursor } = JSON.parse(String(init?.body));
      requests.push(cursor);
      const response = await fetch(url, init);
      if (cursor === 64 && response.ok) {
        await response.arrayBuffer();
        throw Error("lost receipt");
      }
      return response;
    },
  });

  assert.equal((await client.step(false, signal())).cursor, 64);
  assert.deepEqual(requests, [0, 64]);
  await assert.rejects(client.step(false, signal()), /lost receipt/);
  assert.deepEqual(author.status(), { cursor: 64, pending: 117, conflicts: 0 });
  author.db.close();

  // The other replica has the grade before the author even restarts.
  await reader.step(false, signal());
  assert.equal(reader.status().cursor, 181);
  assert.deepEqual(reader.db.query("SELECT ease,time FROM revlog"), [[4, 1000]]);
  const restarted = connect(mac);
  for (let i = 0; i < 4 && restarted.status().pending; i++) await restarted.step(false, signal());
  assert.deepEqual(restarted.status(), reader.status());
  verify(reader.db);
  for (const table of ["revlog", "notes", "decks", "cards", "orbit_versions"]) {
    const sql = "SELECT * FROM " + table + " ORDER BY 1";
    assert.deepEqual(restarted.db.query(sql), reader.db.query(sql), table);
  }
});
