import test from "node:test";
import assert from "node:assert/strict";
import { createSyncClient, selectSnapshot } from "../src/index.ts";

test("a local receipt cannot be overwritten by an earlier background read", async () => {
  const client = createSyncClient();
  let calls = 0;
  const previous = Promise.withResolvers();
  const deck = client.preload({
    key: "deck",
    load: () => (++calls === 2 ? previous.promise : { title: calls === 1 ? "Old" : "Saved" }),
  });
  await deck.ready;
  const title = selectSnapshot(deck, (d) => ({ title: d.title }));
  assert.equal(title(), title());
  const observed = [];
  deck.subscribe(() => observed.push(title().title));
  const reading = deck.refresh();
  deck.update(() => ({ title: "Saved" }));
  previous.resolve({ title: "Old" });
  await reading;
  assert.deepEqual(observed, ["Saved", "Saved"]);
  assert.equal(deck.getSnapshot().title, "Saved");
  client.dispose();
});

test("retry replaces a failed cold handle and retains observed data across eviction", async () => {
  const client = createSyncClient({ capacity: 1 });
  let attempts = 0;
  const query = {
    key: "notes",
    load: () => {
      if (++attempts === 1) throw Error("read failed");
      return 42;
    },
  };
  const initial = client.preload(query);
  await assert.rejects(initial.ready, /read failed/);
  await client.retry(query);
  const next = client.preload(query);
  assert.notEqual(next, initial);
  assert.equal(next.getSnapshot(), 42);
  const detach = next.subscribe(() => {});
  await client.read({ key: "cards", load: () => [] });
  assert.equal(client.preload(query), next);
  detach();
  client.dispose();
});

test("invalidations coalesce and disposal aborts the pending local read", async () => {
  const client = createSyncClient();
  const held = Promise.withResolvers();
  let signal;
  const deck = client.preload({
    key: "deck",
    load: (request) => {
      signal = request;
      return held.promise;
    },
  });
  assert.equal(deck.invalidate(), deck.ready);
  client.dispose();
  assert.ok(signal.aborted);
  held.resolve("Discarded");
  await assert.rejects(deck.ready);
  assert.equal(deck.hasValue, false);
});

test("a discarded first read cannot take away the retry screen or replace a warm library on failure", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const first = Promise.withResolvers();
  const cold = Error("Library unavailable");
  const warm = Error("Refresh interrupted");
  const saved = { due: 3 };
  const updated = { due: 2 };
  const results = [first.promise, cold, saved, warm, updated];
  const query = {
    key: "library",
    initialErrorValue: null,
    load() {
      const result = results.shift();
      if (result instanceof Error) throw result;
      return result;
    },
  };
  const library = client.preload(query);
  const snapshots = [];
  library.subscribe(() => snapshots.push(library.getSnapshot()));
  // A grade arrives before the first successful result has been published.
  // Its replacement read fails. No screen has ever seen a usable value.
  const pending = library.invalidate();
  first.resolve({ due: 4 });
  await pending;
  assert.equal(library.getSnapshot(), null);
  assert.equal(library.getError(), cold);
  await client.retry(query);
  assert.equal(client.preload(query), library);
  assert.equal(library.getSnapshot(), saved);
  assert.equal(library.getError(), undefined);

  // A failed refresh must not publish a fresh object or reapply edits.
  const settle = library.optimistic((deck) => ({ due: deck.due - 1 }));
  const visible = library.getSnapshot();
  await library.invalidate();
  assert.equal(library.getSnapshot(), visible);
  assert.equal(library.getError(), warm);
  settle();
  assert.equal(library.getSnapshot(), saved);
  await library.refresh();
  assert.equal(library.getSnapshot(), updated);
  assert.equal(library.getError(), undefined);
  assert.deepEqual(snapshots, [null, saved, visible, visible, saved, updated]);
});
