import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createProfileAdapter, createSyncClient } from "../src/index.ts";

const counts = { cursor: 0, pending: 0, conflicts: 0 };
const page = { ...counts, changed: false, more: false };

function setup(t, paused = false) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient({ paused });
  t.after(() => client.dispose());
  const tick = async (ms = 0) => {
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  return { client, tick };
}

test("a profile stays paused across connections, foreground changes and online events", async (t) => {
  const { client, tick } = setup(t, true);
  const exchanges = [];
  let pending = 0;
  let reconnect;
  const channel = (name) => ({
    local: async () => ({ ...counts, pending }),
    step: async () => {
      exchanges.push(name);
      return page;
    },
    subscribe(_, online) {
      reconnect = online;
      return () => {};
    },
  });
  const adapter = createProfileAdapter({
    collection: channel("collection"),
    media: channel("media"),
  });
  client.connect(adapter);
  await tick();
  const library = client.preload({
    key: "library",
    load: () => pending,
    dependencies: ["collection"],
  });
  await library.ready;
  await client.mutate(() => ++pending, undefined, { affects: ["collection"] });
  await tick(100);
  assert.equal(library.getSnapshot(), 1);
  assert.equal(client.getSnapshot().pending, 1);
  assert.match(client.pendingNotice.getSnapshot(), /^Sync paused/);
  client.setActive(false);
  client.setActive(true);
  reconnect();
  client.syncNow();
  client.connect(adapter);
  await tick(10000);
  assert.deepEqual(exchanges, []);
  client.setActive(false);
  client.setPaused(false);
  client.connect(adapter);
  await tick();
  assert.deepEqual(exchanges, []);
  client.setActive(true);
  await tick();
  assert.deepEqual(exchanges.sort(), ["collection", "media"]);
});

test("pause cancels a poll but publishes its committed prefix without requesting another page", async (t) => {
  const { client, tick } = setup(t);
  const request = Promise.withResolvers();
  const signals = [];
  const titles = ["Old", "New"];
  const library = client.preload({
    key: "library",
    load: () => titles.shift(),
    dependencies: ["collection"],
  });
  await library.ready;
  client.connect({
    async step(wait, signal) {
      signals.push(signal);
      if (wait) return request.promise;
      return page;
    },
  });
  await tick();
  await tick(100);
  assert.equal(signals.length, 2);
  client.setPaused(true);
  assert.equal(signals[1].aborted, true);
  request.resolve({ ...page, cursor: 1, changed: true, more: true });
  await tick();
  await tick(60000);
  assert.equal(signals.length, 2);
  assert.equal(client.getSnapshot().cursor, 1);
  assert.equal(library.getSnapshot(), "New");
});

test("resuming transfers cannot bypass a recovery block and retry cannot bypass a user pause", async (t) => {
  const { client, tick } = setup(t);
  let calls = 0;
  client.connect({ step: async () => (++calls === 1 ? { ...page, historyMismatch: true } : page) });
  await tick();
  client.setPaused(true);
  client.syncNow();
  client.setPaused(false);
  await tick();
  assert.equal(calls, 1);
  assert.equal(client.getSnapshot().historyMismatch, true);
  client.syncNow();
  await tick();
  assert.equal(calls, 2);
});
