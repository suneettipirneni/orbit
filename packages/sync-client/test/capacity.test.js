import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createRelayAdapter,
  createSyncClient,
  describeInitialMedia,
  describeMediaRecovery,
  describeSyncUpdate,
} from "../src/index.ts";

const relay = { url: "https://example.test/v1/changes", token: "1".repeat(64) };

test(
  "a full relay waits for Retry while new grades still update the local count",
  { timeout: 4000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const first = { id: "a".repeat(24), body: "b".repeat(32) };
    const second = { id: "c".repeat(24), body: "d".repeat(32) };
    const packets = [first];
    const uploads = [];
    let cursor = 0;
    client.connect(
      createRelayAdapter({
        ...relay,
        store: {
          status: () => ({ cursor, pending: packets.length, conflicts: 0 }),
          pending: () => ({ cursor, packets }),
          apply(next) {
            cursor = next;
            packets.shift();
            return { changed: [] };
          },
        },
        fetch: async (_, request) => {
          const sent = JSON.parse(request.body).packets;
          uploads.push(sent);
          if (uploads.length === 1) return new Response(null, { status: 507 });
          return Response.json({
            head: 2,
            changes: sent.map((packet, i) => ({ ...packet, cursor: i + 1, verdict: "accepted" })),
          });
        },
      }),
    );
    while (!client.getSnapshot().serverStorageFull) await delay(2);
    await client.mutate(() => packets.push(second));
    while (client.getSnapshot().pending !== 2) await delay(2);
    client.setActive(false);
    client.setActive(true);
    await delay(25);
    assert.deepEqual(uploads, [[first]]);
    assert.equal(client.getSnapshot().lastSync, 0);
    assert.match(describeSyncUpdate(client.getSnapshot()), /out of storage.*2 changes saved/);
    assert.equal(client.pendingNotice.getSnapshot(), "");

    client.syncNow();
    while (!client.getSnapshot().lastSync) await delay(2);
    assert.deepEqual(uploads[1], [first, second]);
    assert.equal(client.getSnapshot().pending, 0);
    assert.equal(client.getSnapshot().serverStorageFull, undefined);
  },
);

test("a full relay on the initial attachment GET leaves the file eligible for retry", async () => {
  let skipped = 0;
  let installed = 0;
  let status = 507;
  const adapter = createRelayAdapter({
    ...relay,
    channel: "media",
    store: {
      status: () => ({ pending: 0, cursor: 0, conflicts: 0, seedRemaining: 1 }),
      pending: () => ({ cursor: 0, packets: [], seed: "a".repeat(64) }),
      seedFailed() {
        skipped++;
      },
      seedChunk() {
        installed++;
        return { changed: [] };
      },
    },
    fetch: async (url) =>
      url.endsWith("/v1/media")
        ? Response.json({ head: 0, changes: [] })
        : new Response(null, { status }),
  });
  const page = await adapter.step(false, AbortSignal.timeout(1000));
  assert.equal(page.serverStorageFull, true);
  assert.equal(page.more, false);
  assert.match(describeMediaRecovery(page), /Attachment sync paused.*out of storage/);
  assert.equal(describeInitialMedia({ ...page, offline: true }), "");
  assert.equal(skipped, 0);
  assert.equal(installed, 0);

  // A temporary failure still follows the ordinary backoff path.
  status = 503;
  await assert.rejects(adapter.step(false, AbortSignal.timeout(1000)), /download failed/);
  assert.equal(skipped, 1);
});

test("the capacity warning omits the saved-work count when the queue is empty", () => {
  const warning = describeSyncUpdate({ pending: 0, serverStorageFull: true });
  assert.match(warning, /out of storage/);
  assert.doesNotMatch(warning, /saved on this device/);
});
