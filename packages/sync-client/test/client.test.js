import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSyncClient } from "../src/index.js";

test("preload shares one cold read, keeps a stable snapshot, rejects stale results", async () => {
  const client = createSyncClient();
  let calls = 0;
  const first = Promise.withResolvers();
  const last = Promise.withResolvers();
  const query = {
    key: "deck/1",
    dependencies: ["decks", "deck/1"],
    load: () => (++calls === 1 ? first.promise : last.promise),
  };
  const handle = client.preload(query);
  assert.equal(handle, client.preload(query));
  const versions = [];
  const stop = handle.subscribe(() => versions.push(handle.getSnapshot()));
  client.invalidate(["decks", "deck/1"]);
  first.resolve("stale");
  last.resolve("final");
  await handle.ready;
  assert.deepEqual(versions, ["final"]);
  assert.equal(await client.read(query), "final");
  assert.equal(calls, 2);
  stop();
  stop();
  client.invalidate(["unrelated"]);
  assert.equal(calls, 2);
  client.dispose();
});

test("optimistic rollback preserves a later change and repeated activations share a receipt", async () => {
  const client = createSyncClient();
  const deck = client.preload({ key: "deck", load: () => ({ name: "A", count: 3 }) });
  await deck.ready;
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const start = (name, task) =>
    client.mutate(() => task.promise, name, {
      id: name,
      lane: "deck",
      optimistic(value) {
        const patch = deck.optimistic((d) => ({ ...d, name: value }));
        return (receipt) => patch(receipt ? (d) => ({ ...d, name: receipt }) : undefined);
      },
    });
  const a = start("B", first);
  assert.equal(start("B", first), a);
  const b = start("C", second);
  assert.equal(deck.getSnapshot().name, "C");
  first.reject(Error("disk full"));
  await assert.rejects(a, /disk full/);
  assert.equal(deck.getSnapshot().name, "C");
  second.resolve("C");
  await b;
  assert.deepEqual(deck.getSnapshot(), { name: "C", count: 3 });
  client.dispose();
});

test("background refresh errors leave the last good data readable", async () => {
  const client = createSyncClient();
  let fail = false;
  const data = client.preload({
    key: "notes",
    load: () => {
      if (fail) throw Error("read");
      return [1];
    },
  });
  await data.ready;
  const original = data.getSnapshot();
  fail = true;
  await data.refresh();
  assert.equal(data.getSnapshot(), original);
  assert.match(data.getError().message, /read/);
  client.dispose();
});

test("an imperative client can grade during a never-resolving request and disconnect cleanly", async () => {
  const client = createSyncClient();
  const entered = Promise.withResolvers();
  const stop = client.connect({
    step: async (_, signal) => {
      entered.resolve(signal);
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      );
    },
  });
  const signal = await entered.promise;
  assert.equal(await client.mutate(async (input) => input, "good"), "good");
  stop();
  assert.equal(signal.aborted, true);
  client.dispose();
});

test("reconnect resumes after failure, drains pages and ignores a detached adapter", async () => {
  const client = createSyncClient();
  let attempts = 0;
  const page = Promise.withResolvers();
  const offline = Promise.withResolvers();
  const stop = client.subscribe(() => {
    if (client.getSnapshot().offline) offline.resolve();
  });
  client.connect({
    step: async () => {
      if (++attempts === 1) throw Error("offline");
      if (attempts === 2) return { cursor: 1, more: true, changed: true, conflicts: 0, pending: 0 };
      return page.promise;
    },
  });
  await offline.promise;
  client.syncNow();
  for (let i = 0; i < 100 && attempts < 3; i++) await delay(5);
  assert.equal(attempts, 3);
  assert.equal(client.getSnapshot().offline, false);
  client.disconnect();
  page.resolve({ cursor: 2, pending: 0, conflicts: 1 });
  await delay(10);
  assert.equal(client.getSnapshot().cursor, 1);
  stop();
  client.dispose();
});

test(
  "only a relevant change advances the review revision, including legacy pages",
  { timeout: 3000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const revisions = [];
    const published = [];
    const done = Promise.withResolvers();
    client.subscribe(() => {
      const { revision, reviewRevision } = client.getSnapshot();
      revisions.push([revision, reviewRevision]);
      if (revisions.length === 6) done.resolve();
    });
    let cursor = 0;
    client.connect({
      changed(keys, reviewChanged) {
        published.push([keys, reviewChanged]);
      },
      async step() {
        // Unrelated edit, active note, unrelated edit, echo, legacy owner, idle.
        cursor++;
        return {
          cursor: Math.min(cursor, 5),
          changed: cursor !== 4 && cursor !== 6,
          ...(cursor < 5 && { reviewChanged: cursor === 2 }),
          keys: ["note-" + cursor],
          more: cursor < 6,
          pending: 0,
          conflicts: 0,
        };
      },
    });
    await done.promise;
    assert.deepEqual(revisions, [
      [1, 0],
      [2, 2],
      [3, 2],
      [3, 2],
      [5, 5],
      [5, 5],
    ]);
    assert.deepEqual(published, [
      [["note-1"], false],
      [["note-2"], true],
      [["note-3"], false],
      [["note-5"], true],
    ]);
  },
);

test(
  "offline writes refresh local counts during a stalled retry and discard older reads",
  { timeout: 3000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const offline = Promise.withResolvers();
    const stalled = Promise.withResolvers();
    const firstRead = Promise.withResolvers();
    let attempts = 0;
    let pending = 0;
    client.subscribe(() => {
      if (client.getSnapshot().offline) offline.resolve();
    });
    client.connect({
      async local() {
        if (pending === 1) return firstRead.promise;
        return { cursor: 3, pending, conflicts: 0 };
      },
      async step(_, signal) {
        if (!attempts++) throw Error("offline");
        stalled.resolve();
        return new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        );
      },
    });
    await offline.promise;
    const grade = () => client.mutate(async () => ++pending);
    await grade();
    client.syncNow();
    await stalled.promise;
    await grade();
    assert.equal(client.getSnapshot().pending, 2);
    firstRead.resolve({ cursor: 3, pending: 1, conflicts: 0 });
    await delay(0);
    assert.equal(client.getSnapshot().pending, 2);
    assert.equal(client.getSnapshot().offline, true);
  },
);
