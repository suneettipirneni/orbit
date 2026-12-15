import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../src/index.ts";

test("a burst that finishes backwards releases cold reads without further input", async (t) => {
  const client = createSyncClient({ capacity: 16 });
  t.after(() => client.dispose());
  const signals = new Map();
  const reads = Array.from({ length: 512 }, (_, i) => {
    const read = Promise.withResolvers();
    const handle = client.preload({
      key: "note:" + i,
      dependencies: ["notes"],
      load(signal) {
        signals.set(i, signal);
        return read.promise;
      },
    });
    return { read, handle };
  });
  assert.equal([...signals.values()].filter((s) => s.aborted).length, 0);
  for (const { read } of reads.toReversed()) read.resolve(new Uint8Array(64 * 1024));
  await Promise.all(reads.map(({ handle }) => handle.ready));
  for (const [id, signal] of signals) assert.equal(signal.aborted, id < 496);
  assert.equal(client.preload({ key: "note:511", load: () => assert.fail() }), reads[511].handle);
});

test("a mounted page, optimistic edit and pending refresh survive pressure until released", async (t) => {
  const client = createSyncClient({ capacity: 1 });
  t.after(() => client.dispose());
  const live = new Set();
  const query = (key) => ({
    key,
    load(signal) {
      live.add(key);
      signal.addEventListener("abort", () => live.delete(key), { once: true });
      return 1;
    },
  });
  const mounted = client.preload(query("visible"));
  await mounted.ready;
  const detach = mounted.subscribe(() => {});
  const draft = client.preload(query("draft"));
  await draft.ready;
  const settle = draft.optimistic((n) => n + 1);
  const wait = Promise.withResolvers();
  let loading = false;
  const refresh = query("refresh");
  const page = client.preload({
    ...refresh,
    load: (signal) => (loading ? wait.promise : refresh.load(signal)),
  });
  await page.ready;
  loading = true;
  const work = page.refresh();
  await client.read(query("latest"));
  assert.deepEqual([...live], ["visible", "draft", "refresh", "latest"]);
  detach();
  // React can immediately subscribe again during a commit. The cache
  // must not split this value into two independent stores in that gap.
  const again = mounted.subscribe(() => {});
  settle();
  wait.resolve(2);
  await work;
  assert.deepEqual([...live], ["visible", "latest"]);
  again();
  await Promise.resolve();
  assert.deepEqual([...live], ["latest"]);
  client.dispose();
  assert.equal(live.size, 0);
});

test("an evicted route rejoins a fresh page and cannot reopen a disposed profile", async () => {
  const client = createSyncClient({ capacity: 1 });
  let reads = 0;
  const query = { key: "library", load: () => ++reads };
  const first = client.preload(query);
  await first.ready;
  await client.read({ key: "search", load: () => true });
  assert.equal(first.hasValue, false);
  assert.throws(() => first.getSnapshot(), /expired/);
  const next = first.current();
  assert.notEqual(first, next);
  assert.equal(first.current(), next);
  await next.ready;
  assert.equal(next.getSnapshot(), 2);
  client.dispose();
  assert.throws(() => first.current(), /closed/);
  assert.throws(() => next.current(), /closed/);
  assert.equal(reads, 2);
});

test("one-shot readers resolve even when their keys age out before loading", async () => {
  const client = createSyncClient({ capacity: 1 });
  const values = Array.from({ length: 64 }, (_, i) => i);
  const reads = values.map((i) => client.read({ key: "page:" + i, load: () => i }));
  assert.deepEqual(await Promise.all(reads), values);
  client.dispose();
});

test("an idle query skips catch-up but protects subscribers, predictions and pending reads", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  let reads = 0;
  const query = {
    key: "menu",
    dependencies: ["items"],
    refreshWhenInactive: false,
    load: () => ++reads,
  };
  const original = client.preload(query);
  await original.ready;
  const detach = original.subscribe(() => {});
  client.invalidate(["items"]);
  await original.refresh();
  assert.equal(original.getSnapshot(), 2);
  const settle = original.optimistic((count) => count + 10);
  detach();
  client.invalidate(["items"]);
  await original.refresh();
  assert.equal(original.getSnapshot(), 13);
  settle();
  for (let page = 0; page < 100; page++) {
    client.invalidate(["items"]);
    await Promise.resolve();
  }
  assert.equal(reads, 3);
  assert.equal(original.hasValue, false);
  const reopened = original.current();
  client.invalidate(["items"]);
  await reopened.ready;
  assert.equal(reopened.getSnapshot(), 5);
});

test("an eviction callback can reopen another invalidated page without losing its replacement", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const options = { dependencies: ["items"], refreshWhenInactive: false };
  const detail = { ...options, key: "detail", load: () => "new" };
  let reopened;
  await client.read({
    ...options,
    key: "list",
    load(signal) {
      signal.addEventListener("abort", () => {
        client.invalidate(["items"]);
        reopened = client.preload(detail);
      });
      return [];
    },
  });
  await client.read(detail);
  client.invalidate(["items"]);
  await reopened.ready;
  assert.equal(client.preload(detail), reopened);
});
