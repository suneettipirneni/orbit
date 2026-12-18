import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient, defineQueryGroup } from "../src/index.ts";

test("one query declaration supports independent offline profiles and shared dependencies", async (t) => {
  const a = createSyncClient(),
    b = createSyncClient();
  t.after(() => {
    a.dispose();
    b.dispose();
  });
  const orders = defineQueryGroup({ topic: "orders", observes: ["inventory", "orders"] });
  const items = defineQueryGroup({
    topic: "inventory",
    affects: ["orders", "inventory"],
    order: "parallel",
  });
  let label = "original",
    reads = 0;
  const query = orders.queryOptions({
    key: ["list"],
    load: () => {
      reads++;
      return label;
    },
  });
  const page = a.preload(query);
  assert.equal(a.preload(query), page);
  assert.deepEqual(query.dependencies, ["orders", "inventory"]);
  await page.ready;
  assert.equal(await b.read({ ...query, load: () => "private" }), "private");
  assert.equal(items.mutationOptions().lane, undefined);
  await a.mutate(
    () => {
      label = "saved";
    },
    undefined,
    items.mutationOptions(),
  );
  await setImmediate();
  assert.equal(reads, 2);
  assert.equal(page.getSnapshot(), "saved");
  assert.equal(await b.read(query), "private");
  assert.notEqual(orders.mutationOptions().lane, undefined);
});

test("a failed command frees its key without blocking unrelated records", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const group = defineQueryGroup({ topic: "orders", order: "byKey" });
  const first = Promise.withResolvers(),
    events = [];
  const edit = (key, action) => client.mutate(action, undefined, group.mutationOptions([key]));
  const failed = edit(1, () => {
    events.push("start");
    return first.promise;
  });
  const next = edit(1, () => events.push("retry"));
  await edit("1", () => events.push("other"));
  assert.deepEqual(events, ["start", "other"]);
  first.reject(Error("offline save failed"));
  await assert.rejects(failed, /offline save failed/);
  await next;
  assert.deepEqual(events, ["start", "other", "retry"]);
});

test("keys keep tuple boundaries and reject lossy numeric identities", () => {
  assert.throws(() => defineQueryGroup({ topic: " " }), /topic/);
  const group = defineQueryGroup({ topic: "orders", order: "byKey" });
  const key = (...parts) => group.queryOptions({ key: parts, load: () => 0 }).key;
  assert.notEqual(key("a", "b"), key("a,b"));
  assert.notEqual(key(null), key(false));
  assert.notEqual(key(7), key("7"));
  for (const value of [NaN, Infinity, 1.2, Number.MAX_SAFE_INTEGER + 1, undefined, {}])
    assert.throws(() => key(value), /safe integers/);
  assert.throws(() => group.mutationOptions([]), /needs a key/);
  assert.throws(() => group.mutationOptions(), /needs a key/);
});
