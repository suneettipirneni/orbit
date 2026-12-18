import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createSyncClient,
  createRelayAdapter,
  describeMediaRecovery,
  describeSyncUpdate,
} from "../src/index.ts";

for (const [version, target] of [
  [undefined, "server"],
  ["2", "server"],
  ["3", "server"],
  ["4", "server"],
  ["5", "server"],
  ["7", "app"],
]) {
  test(
    "protocol mismatch with " +
      (version ?? "an unmarked relay") +
      " retains local work until retry",
    { timeout: 4000 },
    async (t) => {
      const client = createSyncClient();
      t.after(() => client.dispose());
      const packet = { id: "a".repeat(24), body: "b".repeat(32) };
      let cursor = 0,
        pending = 0,
        allowed = false,
        attempts = 0;
      const adapter = createRelayAdapter({
        url: "https://example.test/v1/changes",
        token: "b".repeat(64),
        store: {
          status: () => ({ cursor, pending, conflicts: 0 }),
          pending: () => ({ cursor, packets: pending ? [packet] : [] }),
          apply(next, entry) {
            assert.equal(entry.id, packet.id);
            cursor = next;
            pending = 0;
            return { changed: [] };
          },
        },
        fetch: async (_, init) => {
          attempts++;
          const body = JSON.parse(init.body);
          assert.equal(body.protocol, 6);
          if (!allowed)
            return new Response(null, {
              status: 426,
              headers: version ? { "Orbit-Protocol": version } : {},
            });
          assert.deepEqual(body.packets, [packet]);
          return Response.json({
            head: 1,
            changes: [{ cursor: 1, ...packet, verdict: "accepted" }],
          });
        },
      });
      client.connect(adapter);
      while (!client.getSnapshot().updateRequired) await delay(2);
      await client.mutate(() => ++pending);
      while (!client.getSnapshot().pending) await delay(2);
      const state = client.getSnapshot();
      assert.equal(state.updateRequired, target);
      assert(!state.accessDenied);
      assert.equal(state.lastSync, 0);
      assert.equal(client.pendingNotice.getSnapshot(), "");
      assert.equal(
        describeSyncUpdate(state),
        "Update " +
          (target === "app" ? "the app" : "the sync server") +
          " to resume syncing. One change saved on this device.",
      );
      assert.equal(attempts, 1);
      allowed = true;
      client.syncNow();
      while (!client.getSnapshot().lastSync) await delay(2);
      assert.equal(client.getSnapshot().cursor, 1);
      assert.equal(client.getSnapshot().pending, 0);
      assert.equal(describeSyncUpdate(client.getSnapshot()), "");
    },
  );
}

test("an older server gets a timed retry while local saves keep the same deadline", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let pending = 0;
  let attempts = 0;
  const counts = () => ({ cursor: 7, pending, conflicts: 0 });
  client.connect({
    local: async () => counts(),
    async step() {
      attempts++;
      if (attempts === 1)
        return { ...counts(), changed: false, more: false, updateRequired: "server" };
      pending = 0;
      return { ...counts(), cursor: 8, changed: false, more: false };
    },
  });
  async function tick(ms) {
    t.mock.timers.tick(ms);
    await Promise.resolve();
  }
  await tick(0);
  assert.equal(client.getSnapshot().updateRequired, "server");
  await tick(59000);
  await client.mutate(() => ++pending);
  await tick(999);
  assert.equal(client.getSnapshot().pending, 1);
  assert.equal(attempts, 1);
  await tick(1);
  assert.equal(attempts, 2);
  assert.equal(client.getSnapshot().updateRequired, undefined);
  assert.equal(client.getSnapshot().pending, 0);
  assert.equal(client.getSnapshot().cursor, 8);
});

test("the repair message follows the session's pause reason for both streams", () => {
  const state = { pending: 1, invalidPacket: 0 };
  assert.match(describeSyncUpdate(state), /verify encrypted change 0/);
  assert.match(describeMediaRecovery(state), /verify attachment change 0/);
  for (const describe of [describeSyncUpdate, describeMediaRecovery]) {
    assert.equal(describe({ ...state, accessDenied: true }), "");
    assert.match(describe({ ...state, updateRequired: "app" }), /^Update the app/);
  }
});
