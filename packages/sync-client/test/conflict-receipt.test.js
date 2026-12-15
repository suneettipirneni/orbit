import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

const decision = { id: "one", version: "v1", choice: "restore" };

// The database may commit a decision well before the bridge delivers
// its response. Hold that reply until a newer snapshot reaches readers.
async function delayed(t, counts) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const reply = Promise.withResolvers();
  const started = Promise.withResolvers();
  const client = createSyncClient({
    conflicts: {
      resolve() {
        started.resolve();
        return reply.promise;
      },
    },
  });
  t.after(() => client.dispose());
  client.connect({
    local: async () => ({ cursor: 8, conflicts: 1, pending: 0 }),
    step: async () => ({ ...counts, changed: true, more: false }),
  });
  await setImmediate();
  const saving = client.conflicts.resolve(decision);
  await started.promise;
  t.mock.timers.tick(0);
  await setImmediate();
  const current = client.getSnapshot();
  assert.equal(current.cursor, counts.cursor);
  return {
    client,
    current,
    async finish(progress) {
      const receipt = { ...progress, remaining: 0, changed: ["items"] };
      reply.resolve(receipt);
      assert.equal(await saving, receipt);
    },
  };
}

for (const [reason, counts, receipt] of [
  [
    "valid progress with an unsafe cursor",
    { cursor: 9, conflicts: 1, pending: 1 },
    { cursor: Number.MAX_SAFE_INTEGER + 1, pending: 2 },
  ],
  ["an ordered echo", { cursor: 9, conflicts: 0, pending: 0 }, { cursor: 8, pending: 1 }],
  ["another local save", { cursor: 8, conflicts: 0, pending: 2 }, { cursor: 8, pending: 1 }],
  ["a new conflict", { cursor: 10, conflicts: 1, pending: 1 }, { cursor: 8, pending: 1 }],
  ["a newer page on a legacy host", { cursor: 9, conflicts: 0, pending: 0 }, { pending: 1 }],
]) {
  test("a delayed decision cannot overwrite " + reason, async (t) => {
    const { client, current, finish } = await delayed(t, counts);
    await finish(receipt);
    assert.equal(client.getSnapshot(), current);
  });
}

test("a decision from a later position can retire already acknowledged work", async (t) => {
  const { client, current, finish } = await delayed(t, { cursor: 9, conflicts: 1, pending: 3 });
  await finish({ cursor: 12, pending: 1 });
  assert.deepEqual(client.getSnapshot(), { ...current, cursor: 12, pending: 1, conflicts: 0 });
});
