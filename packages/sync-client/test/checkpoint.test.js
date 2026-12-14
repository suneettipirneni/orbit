import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createRelayAdapter, createSyncClient, describeSyncUpdate } from "../src/index.ts";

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
    assert.match(describeSyncUpdate(client.getSnapshot()), /history differs.*One change saved/);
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
