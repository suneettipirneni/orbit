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
