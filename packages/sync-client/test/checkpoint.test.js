import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createRelayAdapter,
  createSyncClient,
  describeSyncUpdate,
  describeMediaRecovery,
  describeInitialMedia,
} from "../src/index.ts";

const url = "https://example.test/v1/changes";
const token = "1".repeat(64);
const checkpoint = "a".repeat(64);
const packet = { id: "b".repeat(24), body: "c".repeat(32) };

test(
  "a history mismatch waits for manual retry while local saves continue",
  { timeout: 4000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    let pending = 0;
    let calls = 0;
    const adapter = createRelayAdapter({
      url,
      token,
      store: {
        status: () => ({ cursor: 40, pending, conflicts: 0 }),
        pending: () => ({ cursor: 40, checkpoint, packets: pending ? [packet] : [] }),
        apply() {
          throw Error("Unexpected replay");
        },
      },
      fetch: async (_, request) => {
        calls++;
        const body = JSON.parse(request.body);
        assert.equal(body.checkpoint, checkpoint);
        assert.equal(body.cursor, 40);
        if (calls === 1) return new Response(null, { status: 412 });
        assert.deepEqual(body.packets, [packet]);
        // An older v3 relay rejects the JSON field. Never retry without it.
        return new Response(null, { status: 422 });
      },
    });
    client.connect(adapter);
    while (!client.getSnapshot().historyMismatch) await delay(2);
    await client.mutate(() => ++pending);
    while (!client.getSnapshot().pending) await delay(2);
    client.setActive(false);
    client.setActive(true);
    await delay(25);
    assert.equal(calls, 1);
    assert.match(
      describeSyncUpdate(client.getSnapshot()),
      /history differs.*recovery snapshot.*One change saved/,
    );
    assert.equal(client.pendingNotice.getSnapshot(), "");
    client.syncNow();
    while (!client.getSnapshot().updateRequired) await delay(2);
    const state = client.getSnapshot();
    assert.equal(state.updateRequired, "server");
    assert.equal(state.historyMismatch, undefined);
    assert.equal(state.pending, 1);
    assert.equal(state.lastSync, 0);
    assert.equal(calls, 2);
  },
);

test("a buffered pull must agree with the actual committed digest before replay", async () => {
  let cursor = 0;
  const requests = [];
  const adapter = createRelayAdapter({
    url,
    token,
    store: {
      status: () => ({ cursor, pending: 0, conflicts: 0 }),
      pending: () => ({ cursor, checkpoint: cursor ? checkpoint : "0".repeat(64), packets: [] }),
      apply(next) {
        cursor = next;
        return { changed: [] };
      },
    },
    fetch: async (_, request) => {
      const input = JSON.parse(request.body);
      requests.push(input.checkpoint);
      if (input.checkpoint === checkpoint) return new Response(null, { status: 412 });
      return Response.json({
        delta: 1,
        head: 2,
        changes: [{ ...packet, verdict: "accepted", cursor: input.cursor + 1 }],
        checkpoints: { end: "d".repeat(64), head: "d".repeat(64) },
      });
    },
  });
  await adapter.step(false, AbortSignal.timeout(1000));
  const blocked = await adapter.step(false, AbortSignal.timeout(1000));
  assert.deepEqual(requests, ["0".repeat(64), "d".repeat(64), checkpoint]);
  assert.equal(blocked.historyMismatch, true);
  assert.equal(cursor, 1);
});

test(
  "attachment recovery does not stop grades or send a preview filename",
  { timeout: 4000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const receipt = { cursor: 90, checkpoint: "c".repeat(64) };
    const media = { cursor: 40, pending: 3, receiving: 1, conflicts: 0, seedRemaining: 6 };
    let attempts = 0;
    let grades = 0;
    client.connect({
      async step() {
        return { cursor: grades, pending: 0, conflicts: 0, changed: false, more: false };
      },
      media: createRelayAdapter({
        url,
        token,
        channel: "media",
        store: {
          status: () => media,
          pending: () => ({
            cursor: media.cursor,
            checkpoint,
            receipt: { ...receipt, filename: "private-preview.mp3" },
            packets: [packet],
          }),
        },
        fetch: async (target, request) => {
          assert.equal(new URL(target).pathname, "/v1/media");
          const body = JSON.parse(request.body);
          assert.equal(body.protocol, undefined);
          assert.equal(body.checkpoint, checkpoint);
          assert.deepEqual(body.receipt, receipt);
          attempts++;
          return new Response(null, { status: attempts === 1 ? 412 : 422 });
        },
      }),
    });
    while (!client.media.getSnapshot().historyMismatch) await delay(2);
    const paused = client.media.getSnapshot();
    assert.match(describeMediaRecovery(paused), /restore the matching attachment history/);
    assert.equal(describeInitialMedia(paused), "");
    assert.equal(paused.receiving, 1);
    assert.equal(paused.pending, 3);
    assert.equal(paused.seedRemaining, 6);
    await client.mutate(() => ++grades);
    while (client.getSnapshot().cursor !== 1) await delay(2);
    assert.equal(client.getSnapshot().offline, false);
    assert.equal(attempts, 1);
    client.syncNow();
    while (!client.media.getSnapshot().updateRequired) await delay(2);
    assert.match(describeMediaRecovery(client.media.getSnapshot()), /Update the Orbit Sync server/);
    assert.equal(attempts, 2);
  },
);

test("inconsistent local proofs stop before any packets leave the device", async () => {
  const receipt = { cursor: 5, checkpoint };
  for (const proof of [
    { checkpoint: "broken" },
    { receipt },
    { checkpoint, receipt: { ...receipt, cursor: 4 } },
    { checkpoint, receipt: { ...receipt, checkpoint: "broken" } },
  ]) {
    const client = createRelayAdapter({
      url,
      token,
      channel: "media",
      store: { pending: () => ({ cursor: 4, packets: [packet], ...proof }) },
      fetch: async () => assert.fail("unexpected upload"),
    });
    await assert.rejects(
      client.exchange(AbortSignal.timeout(1000)),
      /Invalid (local sync checkpoint|sync receipt)/,
    );
  }
});

test("an empty response must prove the exact local history at the current cursor", async () => {
  const other = "c".repeat(64);
  for (const page of [null, { head: 4, changes: [], checkpoints: { end: other, head: other } }]) {
    const client = createRelayAdapter({
      url,
      token,
      store: { pending: () => ({ cursor: 4, checkpoint, packets: [] }) },
      fetch: async () => Response.json(page),
    });
    await assert.rejects(
      client.exchange(AbortSignal.timeout(1000)),
      /Invalid sync (checkpoints|page)/,
    );
  }
});
