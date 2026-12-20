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

test("a throwing optimistic projection releases its layer before the next update", async (t) => {
  const client = createSyncClient({ capacity: 1 });
  t.after(() => client.dispose());
  const page = client.preload({ key: "count", load: () => 1 });
  await page.ready;
  const failure = Error("invalid count");
  assert.throws(
    () =>
      page.optimistic(() => {
        throw failure;
      }),
    failure,
  );
  assert.equal(page.getSnapshot(), 1);
  page.update((value) => value + 1);
  assert.equal(page.getSnapshot(), 2);
  await client.read({ key: "other", load: () => 0 });
  assert.throws(() => page.getSnapshot(), /expired/);
});

test("a failed speculative read can be invalidated during settlement and recovered later", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const first = Promise.withResolvers();
  const errors = [Error("busy"), Error("still busy")];
  let reads = 0;
  const page = client.preload({
    key: "speculative",
    dependencies: ["items"],
    load() {
      reads++;
      if (reads === 1) return first.promise;
      if (reads === 2) throw errors[1];
      return "available";
    },
  });
  // Notify after load() handles the failure but before its finally
  // releases the shared promise. The second read has no awaiting screen.
  first.reject(errors[0]);
  queueMicrotask(() => client.invalidate(["items"]));
  await assert.rejects(page.ready, errors[0]);
  assert.equal(page.getError(), errors[1]);
  await page.refresh();
  assert.equal(page.getSnapshot(), "available");
  assert.equal(page.getError(), undefined);
});

test("cold and expired pages reject edits, and a settled optimistic edit cannot run twice", async (t) => {
  assert.throws(() => createSyncClient({ capacity: 0 }), RangeError);
  const client = createSyncClient({ capacity: 1 });
  t.after(() => client.dispose());
  const query = { key: "pending", load: () => 1 };
  const page = client.preload(query);
  const increment = (count) => count + 1;
  assert.throws(() => page.getSnapshot(), /Await resource.ready/);
  assert.throws(() => page.update(increment), /Load a local snapshot/);
  assert.throws(() => page.optimistic(increment), /Load a local snapshot/);
  await page.ready;
  const settle = page.optimistic(increment);
  settle(increment);
  settle(increment);
  assert.equal(page.getSnapshot(), 2);
  await client.read({ key: "other", load: () => 0 });
  await assert.rejects(page.refresh(), { name: "AbortError" });
  assert.throws(() => page.update(increment), /Load a local snapshot/);
  assert.throws(() => page.optimistic(increment), /Load a local snapshot/);
});

test("a failed projection during refresh retains the last fully computed snapshot", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  let source = 1;
  const page = client.preload({ key: "counter", load: () => source });
  await page.ready;
  const rollback = page.optimistic((base) => {
    if (base === 3) throw Error("Incompatible change");
    return base + 1;
  });
  source = 3;
  await page.refresh();
  assert.match(page.getError().message, /Incompatible/);
  assert.equal(page.getSnapshot(), 2);
  rollback();
  // The database write is durable even though its prediction failed.
  assert.equal(page.getSnapshot(), 3);
  await page.refresh();
  assert.equal(page.getSnapshot(), 3);
  assert.equal(page.getError(), undefined);
});

test("a read during cold recovery joins the latest local attempt", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const first = Error("collection opening");
  const next = Promise.withResolvers();
  let reads = 0;
  const query = {
    key: "progress",
    dependencies: ["reviews"],
    load() {
      if (++reads === 1) throw first;
      return next.promise;
    },
  };
  const page = client.preload(query);
  const failed = page.ready;
  await assert.rejects(failed, first);
  client.invalidate(["reviews"]);
  const pending = client.read(query);
  next.resolve(12);
  assert.equal(await pending, 12);
  assert.equal(reads, 2);
  assert.notEqual(page.ready, failed);
  const ready = page.ready;
  await page.refresh();
  assert.equal(page.ready, ready);
});

test("a commit signaled inside the first local read invalidates that read", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  let due = 2;
  const page = client.preload({
    key: "due",
    dependencies: ["cards"],
    load() {
      const count = due;
      if (due === 2) {
        due = 1;
        client.invalidate(["cards"]);
      }
      return count;
    },
  });
  await page.ready;
  assert.equal(page.getSnapshot(), 1);
});

test("an undefined rejection still requires a clean baseline before projecting commits", async () => {
  const client = createSyncClient();
  let commit;
  let reads = 0;
  const page = client.preload({
    key: "failed-baseline",
    initialErrorValue: 0,
    observe(notify) {
      commit = notify;
      return () => {};
    },
    load() {
      return ++reads === 1 ? Promise.reject(undefined) : 10;
    },
  });
  await page.ready;
  assert.equal(page.getSnapshot(), 0);
  commit((value) => value + 1);
  assert.equal(page.getSnapshot(), 0);
  await page.refresh();
  assert.equal(reads, 2);
  assert.equal(page.getSnapshot(), 10);
  commit((value) => value + 1);
  assert.equal(page.getSnapshot(), 11);
  client.dispose();
});
