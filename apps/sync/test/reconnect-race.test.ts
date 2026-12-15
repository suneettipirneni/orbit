import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRelayAdapter, createSyncClient } from "../../../packages/sync-client/src/index.ts";
import { fixture, grade } from "./fixture.ts";
import { assertConverged } from "./convergence.ts";

// The operating system can announce a new connection before the old
// socket reports that its response was lost. The relay already committed
// grade A. Grade B is saved locally before that old request settles.
//
//   relay    accepts A  ----------------> deduplicates A, accepts B
//   client   sends A --> online, saves B --> old error --> sends A+B
test("reconnect before a lost acknowledgment preserves both grades without an offline flash", async (t) => {
  const { mac, phone, config, startRelay, connect, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  const peer = connect(phone);
  grade(author.db, "easy", 900);
  const client = createSyncClient();
  cleanup.push(() => client.dispose());
  const uploads: string[][] = [];
  const offline: boolean[] = [];
  client.subscribe(() => offline.push(client.getSnapshot().offline));
  let online!: () => void;
  const adapter = createRelayAdapter({
    ...config,
    store: author,
    async fetch(url, init) {
      const ids = JSON.parse(String(init?.body)).packets.map((p: { id: string }) => p.id);
      if (ids.length) uploads.push(ids);
      const response = await fetch(url, init);
      if (ids.length && uploads.length === 1 && response.ok) {
        await response.arrayBuffer();
        online();
        await client.mutate((db) => grade(db, "good", 1100), author.db);
        throw Error("Response lost on the old connection");
      }
      return response;
    },
  });
  client.connect({
    ...adapter,
    subscribe(_wake, onOnline) {
      online = onOnline;
      return () => {};
    },
  });
  const signal = AbortSignal.timeout(5000);
  while (client.getSnapshot().cursor < 2) await sleep(5, undefined, { signal });
  client.disconnect();
  assert(!offline.includes(true));
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0].length, 1);
  assert.equal(uploads[1].length, 2);
  assert.equal(uploads[1][0], uploads[0][0]);
  await peer.step(false, signal);
  assertConverged([author, peer], 2);
  assert.deepEqual(peer.db.query("SELECT ease,time FROM revlog ORDER BY time"), [
    [4, 900],
    [3, 1100],
  ]);
});
