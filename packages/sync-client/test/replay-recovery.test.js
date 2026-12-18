import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createRelayAdapter,
  createSyncClient,
  describeSyncUpdate,
  InvalidSyncPacket,
} from "../src/index.ts";

test(
  "publish the saved prefix, pause at the unreadable change and retry from disk",
  { timeout: 4000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());

    // The first grade was already queued before the phone reconnected.
    // The server stores it at 3, but we fail to read a peer's edit at 2.
    // A second grade saved during the pause must follow the first one.
    const packets = ["1", "2", "3", "4"].map((digit) => ({
      id: digit.repeat(24),
      body: digit.repeat(32),
    }));
    const queue = [packets[2]];
    const requests = [];
    const attempted = [];
    const published = [];
    let cursor = 0;
    let repaired = false;
    const adapter = createRelayAdapter({
      url: "https://example.test/v1/changes",
      token: "1".repeat(64),
      store: {
        status: () => ({ cursor, pending: queue.length, conflicts: 0 }),
        pending: () => ({ cursor, packets: [...queue] }),
        apply(next, packet) {
          attempted.push(next);
          if (next === 2 && !repaired) throw new InvalidSyncPacket();
          cursor = next;
          if (packet.id === queue[0]?.id) {
            queue.shift();
            return { changed: [] };
          }
          return { changed: ["decks"] };
        },
      },
      fetch: async (_, request) => {
        const input = JSON.parse(request.body);
        requests.push(input);
        const head = repaired ? 4 : 3;
        return Response.json({
          head,
          changes: packets.slice(input.cursor, head).map((packet, i) => ({
            ...packet,
            cursor: input.cursor + i + 1,
            verdict: "accepted",
          })),
        });
      },
    });
    client.connect({ ...adapter, changed: (keys) => published.push(keys) });
    while (!client.getSnapshot().invalidPacket) await delay(2);
    const paused = client.getSnapshot();
    assert.equal(paused.cursor, 1);
    assert.equal(paused.invalidPacket, 2);
    assert.equal(paused.revision, 1);
    assert.equal(paused.activeRevision, 1);
    assert.equal(paused.offline, true);
    assert.equal(paused.lastSync, 0);
    assert.deepEqual(published, [["collection", "decks"]]);
    assert.deepEqual(attempted, [1, 2]);

    await client.mutate(() => queue.push(packets[3]));
    while (client.getSnapshot().pending !== 2) await delay(2);
    client.setActive(false);
    client.setActive(true);
    await delay(25);
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].packets, [packets[2]]);
    assert.equal(client.pendingNotice.getSnapshot(), "");
    assert.match(describeSyncUpdate(client.getSnapshot()), /encrypted change 2/);

    repaired = true;
    client.syncNow();
    while (!client.getSnapshot().lastSync) await delay(2);
    assert.equal(requests[1].cursor, 1);
    assert.deepEqual(requests[1].packets, packets.slice(2));
    assert.deepEqual(attempted, [1, 2, 2, 3, 4]);
    assert.equal(client.getSnapshot().invalidPacket, undefined);
    assert.equal(client.getSnapshot().offline, false);
    assert.equal(client.getSnapshot().pending, 0);
    assert.equal(client.getSnapshot().cursor, 4);
  },
);
