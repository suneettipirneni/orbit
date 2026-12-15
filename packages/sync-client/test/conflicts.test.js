import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../src/index.ts";

test("local conflict inspection and resolution work without an exchange", async (t) => {
  const entry = { id: "change", version: "v1", kind: "review" };
  const local = Promise.withResolvers();
  const writes = [];
  const host = {
    async inspect() {
      return { entries: [entry], total: 1, next: null };
    },
    async resolve(input) {
      writes.push(input);
      return { remaining: 0, pending: 5, changed: ["cards:[1]"] };
    },
  };
  const client = createSyncClient({ conflicts: host });
  t.after(() => client.dispose());
  client.connect({
    local: async () => ({ pending: 4, conflicts: 1, cursor: 20 }),
    async step() {
      throw Error("Offline");
    },
  });
  client.subscribe(() => {
    if (client.getSnapshot().offline && client.getSnapshot().conflicts === 1) local.resolve();
  });
  await local.promise;
  let reads = 0;
  const queue = client.preload({
    key: "review",
    dependencies: ["collection"],
    load: () => ++reads,
  });
  await queue.ready;
  const [result] = (await client.conflicts.inspect()).entries;
  const first = client.conflicts.resolve({
    ...result,
    choice: "restore",
    secret: "do not forward",
  });
  const second = client.conflicts.resolve({ ...result, choice: "keep" });
  assert.equal(first, second);
  await first;
  assert.deepEqual(writes, [{ id: "change", version: "v1", choice: "restore" }]);
  assert.equal(reads, 2);
  assert.equal(client.getSnapshot().pending, 5);
  assert.equal(client.getSnapshot().conflicts, 0);
  assert(client.getSnapshot().offline);
});

test("an older local read cannot republish a resolved conflict after reconnect", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const old = Promise.withResolvers();
  const ready = Promise.withResolvers();
  client.subscribe(() => ready.resolve());
  client.connect({
    local: () => old.promise,
    async step() {
      return { cursor: 3, pending: 0, conflicts: 0, more: false, changed: true };
    },
  });
  await ready.promise;
  old.resolve({ cursor: 2, conflicts: 1, pending: 0 });
  await old.promise;
  assert.equal(client.getSnapshot().conflicts, 0);
  assert.equal(client.getSnapshot().cursor, 3);
});

test("a late local count cannot restore a conflict at the same cursor during a write", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const old = Promise.withResolvers();
  const receipt = Promise.withResolvers();
  let written;
  client.connect({
    local: () => old.promise,
    step: () => receipt.promise,
    subscribe(wake) {
      written = wake;
      return () => {};
    },
  });
  t.mock.timers.tick(0);
  // The write keeps local sampling alive even after the page arrives.
  // Cursor and outbox size are identical on both samples, but the
  // authoritative receipt already resolved the conflict.
  written();
  const counts = { cursor: 7, pending: 1 };
  receipt.resolve({ ...counts, conflicts: 0, changed: true, more: false });
  await Promise.resolve();
  assert.equal(client.getSnapshot().cursor, 7);
  old.resolve({ ...counts, conflicts: 1 });
  await Promise.resolve();
  assert.equal(client.getSnapshot().conflicts, 0);
});

test("an unpaired client has an empty inbox and cannot invent a conflict decision", async () => {
  const client = createSyncClient();
  assert.deepEqual(await client.conflicts.inspect(), { entries: [], next: null, total: 0 });
  assert.throws(
    () => client.conflicts.resolve({ id: "old", version: "1", choice: "keep" }),
    /no conflict journal/,
  );
  client.dispose();
  await assert.rejects(client.conflicts.inspect(), /closed/);
});

test("scoped conflict pagination preserves the owner's boundary and filter", async (t) => {
  const page = { entries: [{ id: "old", cursor: 3, version: "2" }], total: 2, next: null };
  const client = createSyncClient({
    conflicts: {
      async inspect(before, scope) {
        assert.equal(before, 9);
        assert.equal(scope, "item:42");
        return page;
      },
    },
  });
  t.after(() => client.dispose());
  assert.equal(await client.conflicts.inspect(9, "item:42"), page);
});
