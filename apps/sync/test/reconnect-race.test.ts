import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { reviewNetwork } from "./review-network.ts";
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

// A device handoff can happen between a server commit and its reply.
// The phone studies from the accepted state while the Mac still has A
// in its outbox. Restarting the Mac must neither repeat A nor undo B.
//
//   Mac       grade A -> upload -> close             -> retry A, receive A+B
//   relay                   A ------------------ A+B -> return A+B
//   phone                        receive A -> grade B
test(
  "another device can continue studying after an unacknowledged upload and quit",
  {
    timeout: 20000,
  },
  async (t) => {
    const { mac, phone, config, startRelay, connect, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    const network = await reviewNetwork(config.url, "lost-reply");
    cleanup.push(network.close);
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify({ ...config, url: network.url }));
    const launch = () => {
      const owner = startWorkspaceEngine({
        databasePath: join(mac, "collection.anki2"),
        profile: "Mac",
      });
      cleanup.push(async () => {
        owner.close();
        await owner.closed;
      });
      return owner;
    };
    const first = launch();
    const turn = await first.call("schedulerQueue", { deckId: 1 });
    assert(turn);
    await first.call("schedulerGrade", {
      turn: turn.turn,
      cardId: turn.cardId,
      deckId: 1,
      rating: 4,
      elapsedMs: 900,
    });
    const uploading = first.call("orbitSyncStep", { wait: false }).catch(() => null);
    await network.firstAccepted;
    first.close();
    await first.closed;
    await uploading;

    const peer = connect(phone);
    const deadline = AbortSignal.timeout(10000);
    await peer.step(false, deadline);
    assert.equal(peer.status().cursor, 1);
    grade(peer.db, "good", 1100);
    await peer.step(false, deadline);
    assert.equal(peer.status().cursor, 2);

    const reopened = launch();
    const before = await reopened.call("orbitLocalStatus", {});
    assert.equal(before?.cursor, 0);
    assert.equal(before.pending, 1);
    await reopened.call("orbitSyncStep", { wait: false });
    network.check();
    reopened.close();
    await reopened.closed;
    const author = connect(mac);
    assertConverged([author, peer], 2);
    assert.deepEqual(author.db.query("SELECT ease,time FROM revlog ORDER BY time"), [
      [4, 900],
      [3, 1100],
    ]);
  },
);
