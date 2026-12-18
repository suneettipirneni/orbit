import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createProfileAdapter, createSyncClient } from "../src/index.ts";

const local = { cursor: 7, pending: 1, conflicts: 0 };
const page = { ...local, cursor: 8, pending: 0, more: false, changed: true };

for (const [host, encode] of [
  ["desktop", (value) => value],
  ["Expo", JSON.stringify],
]) {
  test(host + " checks both links independently and refreshes a peer edit", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const client = createSyncClient();
    t.after(() => client.dispose());
    const calls = [];
    let name = "Planets";
    const library = client.preload({
      key: "library",
      dependencies: ["collection"],
      load: () => name,
    });
    await library.ready;
    const adapter = createProfileAdapter({
      collection: {
        async local() {
          calls.push("read collection");
          return encode(local);
        },
        async step(wait, signal) {
          calls.push([wait, signal.aborted]);
          name = "From Mac";
          return encode({ ...page, activeChanged: false, keys: ["deck:1"] });
        },
        changed(keys, review) {
          calls.push([keys, review]);
        },
      },
      media: {
        async local() {
          calls.push("read media");
          return encode(null);
        },
        async step() {
          calls.push("unexpected media transfer");
          return null;
        },
      },
    });
    client.connect(adapter);
    t.mock.timers.tick(0);
    await setImmediate();
    assert.deepEqual(calls, ["read collection", "read media", [false, false], [["deck:1"], false]]);
    assert.equal(library.getSnapshot(), name);
    assert.equal(client.getSnapshot().cursor, 8);
    assert.equal(client.getSnapshot().activeRevision, 0);
    assert.equal(client.media.getSnapshot().lastSync, 0);
  });
}

test("an unreadable profile retries discovery without authorizing an exchange", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let calls = 0;
  let result;
  client.connect(
    createProfileAdapter({
      collection: {
        local: async () => result,
        async step() {
          calls++;
          return page;
        },
      },
    }),
  );
  async function check(reply) {
    result = reply;
    client.syncNow();
    t.mock.timers.tick(0);
    await setImmediate();
  }
  for (const reply of [
    undefined,
    "{",
    "{}",
    false,
    { ...local, cursor: -1 },
    { ...local, pending: 0.5 },
  ]) {
    await check(reply);
    assert.equal(calls, 0);
    assert.equal(client.getSnapshot().offline, true);
  }
  await check(local);
  assert.equal(calls, 1);
  assert.equal(client.getSnapshot().offline, false);
});

test("an incomplete host reply cannot advance the cursor or clear a pending grade", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let reply = { ...page, changed: undefined };
  client.connect(
    createProfileAdapter({
      collection: {
        local: async () => local,
        step: async () => JSON.stringify(reply),
      },
    }),
  );
  t.mock.timers.tick(0);
  await setImmediate();
  const stale = client.getSnapshot();
  assert.equal(stale.offline, true);
  assert.equal(stale.pending, 1);
  assert.equal(stale.cursor, 7);
  assert.equal(stale.lastSync, 0);
  reply = page;
  client.syncNow();
  t.mock.timers.tick(0);
  await setImmediate();
  assert.equal(client.getSnapshot().pending, 0);
  assert.equal(client.getSnapshot().cursor, 8);
});

test("owner errors never echo raw JSON and malformed page hints fail validation", async () => {
  let response;
  const adapter = createProfileAdapter({
    collection: {
      local: async () => "private data",
      step: async () => response,
    },
  });
  await assert.rejects(adapter.local(), {
    message: "Unreadable sync progress from the local owner.",
  });
  for (const malformed of [
    { keys: [42] },
    { more: 0 },
    { activeChanged: "false" },
    { invalidPacket: -1 },
    { updateRequired: "unknown" },
    { seedRemaining: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    response = { ...page, ...malformed };
    await assert.rejects(adapter.step(false, new AbortController().signal), /Invalid sync/);
  }
});

test("a local write interrupts the owner's idle poll and teardown releases the listener", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const started = Promise.withResolvers();
  let released = 0;
  const owner = {
    // Some owners implement these methods on a class. The adapter
    // must preserve the receiver even when the session detaches it.
    subscribe() {
      assert.equal(this, owner);
      return () => released++;
    },
    local: async () => local,
    async step(wait, signal) {
      if (!wait) return page;
      started.resolve(signal);
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      return { ...page, interrupted: true, changed: false };
    },
  };
  const detach = client.connect(createProfileAdapter({ collection: owner }));
  t.mock.timers.tick(0);
  await setImmediate();
  t.mock.timers.tick(100);
  const poll = await started.promise;
  assert.equal(poll.aborted, false);
  await client.mutate(() => "saved locally");
  assert.equal(poll.aborted, true);
  detach();
  assert.equal(released, 1);
});

test("a custom active-view flag must be boolean on the native bridge", async () => {
  let value = false;
  const adapter = createProfileAdapter({
    collection: {
      activeChangeKey: "editorChanged",
      local: async () => local,
      step: async () => JSON.stringify({ ...page, editorChanged: value }),
    },
  });
  const read = () => adapter.step(false, new AbortController().signal);
  assert.equal((await read()).activeChanged, false);
  value = "false";
  await assert.rejects(read, /Invalid sync page/);
});

test("a malformed transfer count cannot stand in for an unlinked profile", async () => {
  const adapter = createProfileAdapter({
    collection: {
      local: async () => ({ ...local, receiving: -1 }),
      step: async () => "null",
    },
  });
  await assert.rejects(adapter.local(), /Invalid sync counters/);
  assert.equal(await adapter.step(false, AbortSignal.timeout(1000)), null);
});
