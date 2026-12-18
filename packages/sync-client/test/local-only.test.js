import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { createSyncClient } from "../src/index.ts";

test("an unlinked profile stays local through edits, foreground and reconnect", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const link = Promise.withResolvers();
  const wake = [];
  let reads = 0,
    exchanges = 0;
  const channel = {
    requireLocalLink: true,
    local() {
      reads++;
      return link.promise;
    },
    subscribe(written, online, visible) {
      wake.push(written, online, visible);
      return () => {};
    },
    async step() {
      exchanges++;
      return null;
    },
  };
  client.connect({ ...channel, media: channel });
  t.mock.timers.tick(0);
  // Local read and save both finish while profile discovery is unresolved.
  assert.equal(await client.read({ key: "deck", load: () => 3 }), 3);
  assert.equal(await client.mutate(() => 4), 4);
  assert.equal(reads, 2);
  assert.equal(exchanges, 0);
  link.resolve(null);
  await setImmediate();
  client.setActive(false);
  client.setActive(true);
  for (const notify of wake) notify();
  client.syncNow();
  await client.mutate(() => 5);
  t.mock.timers.tick(120000);
  await setImmediate();
  assert.equal(exchanges, 0);
  assert.equal(reads, 2);
  for (const state of [client.getSnapshot(), client.media.getSnapshot()]) {
    assert.equal(state.offline, false);
    assert.equal(state.lastSync, 0);
    assert.equal(state.pending, 0);
  }
});

test("a failed profile check retries locally before allowing an exchange", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const calls = [];
  client.connect({
    requireLocalLink: true,
    async local() {
      calls.push("local");
      if (calls.length === 1) throw Error("Local owner starting");
      return null;
    },
    async step() {
      calls.push("exchange");
      return null;
    },
  });
  t.mock.timers.tick(0);
  await setImmediate();
  assert.deepEqual(calls, ["local"]);
  client.syncNow();
  t.mock.timers.tick(0);
  await setImmediate();
  assert.deepEqual(calls, ["local", "local"]);
  assert.equal(client.getSnapshot().offline, false);
});

test("a late result from a closed owner cannot start a transfer in another profile", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const link = Promise.withResolvers();
  let steps = 0;
  const adapter = {
    requireLocalLink: true,
    local: () => link.promise,
    async step() {
      steps++;
      return null;
    },
  };
  client.connect(adapter);
  t.mock.timers.tick(0);
  client.disconnect();
  link.resolve({ cursor: 3, pending: 1, conflicts: 0 });
  await setImmediate();
  assert.equal(steps, 0);
  assert.equal(client.getSnapshot().cursor, 0);
  client.connect(adapter);
  t.mock.timers.tick(0);
  await setImmediate();
  assert.equal(steps, 1);
});
