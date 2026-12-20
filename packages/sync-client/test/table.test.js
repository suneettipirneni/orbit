import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { act } from "react";
import { createSyncClient, defineTable } from "@orbit/sync-client";
import { useSyncQuery } from "@orbit/sync-client/react";
import { mount } from "./react/root.js";

function fixture(rows = []) {
  const listeners = new Set();
  let reads = 0;
  const source = {
    name: "items",
    primaryKey: "id",
    read() {
      reads++;
      return rows;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    source,
    listeners,
    table: defineTable(source),
    reads: () => reads,
    commit(changes) {
      for (const { before, after } of changes) {
        if (before) rows = rows.filter((row) => row.id !== before.id);
        if (after) rows = [...rows, after];
      }
      for (const listener of listeners) listener(changes);
    },
  };
}

test("React shares one subscription and applies a whole local or peer batch without refetch", async (t) => {
  const one = { id: 1, price: 4 };
  const two = { id: 2, price: 9 };
  const { table, commit, reads, listeners } = fixture([one, two]);
  function Screen() {
    const query = table.where("price", "<=", 5).orderBy("price");
    const rows = useSyncQuery(query);
    const count = useSyncQuery(query, (rows) => rows.length);
    return count + ":" + rows.map((row) => row.id).join(",");
  }
  const { text, client, fallbacks } = await mount(t, Screen);
  assert.equal(text(), "1:1");
  const initial = fallbacks();
  const next = { id: 2, price: 3 };
  await act(async () => {
    await client.mutate(commit, [{ before: one }, { before: two, after: next }]);
  });
  assert.equal(text(), "1:2");
  await act(async () => commit([{ after: one }, { before: next, after: two }]));
  assert.equal(text(), "1:1");
  assert.equal(fallbacks(), initial);
  assert.equal(listeners.size, 1);
  assert.equal(reads(), 1);
});

test("ignore unrelated edits, publish once per commit and preserve optimistic layers", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const { table, commit, reads } = fixture();
  const page = client.preload(table.where("active", "=", true).where("id", "!=", 0));
  await page.ready;
  let renders = 0;
  page.subscribe(() => renders++);
  commit([{ after: { id: 0, active: true } }, { after: { id: 1, active: false } }]);
  assert.equal(renders, 0);
  commit([{ after: { id: 4, active: true } }, { after: { id: 2, active: true } }]);
  assert.equal(renders, 1);
  const rollback = page.optimistic((rows) => [...rows, { id: 9 }]);
  commit([{ after: { id: 3, active: true } }]);
  assert.deepEqual(
    page.getSnapshot().map((r) => r.id),
    [2, 3, 4, 9],
  );
  rollback();
  assert.deepEqual(
    page.getSnapshot().map((r) => r.id),
    [2, 3, 4],
  );
  assert.equal(reads(), 1);
});

test("incremental results agree with fresh reads across tied ranks and changing window boundaries", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const { table, commit } = fixture();
  const sorted = table
    .where("id", ">", 0)
    .where("price", ">=", 1)
    .where("price", "<", 5)
    .orderBy("price", "desc");
  const queries = [sorted, sorted.limit(2), sorted.limit(1)];
  const views = queries.map(client.preload);
  await Promise.all(views.map((view) => view.ready));
  const state = new Map();
  for (let i = 0; i < 120; i++) {
    const id = i % 7;
    const before = state.get(id);
    const after = i % 5 || !before ? { id, price: (i * 13 + Math.floor(i / 3)) % 6 } : undefined;
    state.set(id, after);
    commit([{ before, after }]);
    await setImmediate();
    for (const [j, query] of queries.entries()) {
      assert.deepEqual(views[j].getSnapshot(), await query.load(), "commit " + i);
    }
  }
});

test("subscribe before reading, discard stale loads, and detach on eviction and disposal", async () => {
  const client = createSyncClient({ capacity: 1 });
  const { source, listeners, commit } = fixture();
  const first = Promise.withResolvers();
  let pending = true;
  const table = defineTable({ ...source, read: () => (pending ? first.promise : source.read()) });
  const view = client.preload(table);
  const [notify] = listeners;
  commit([{ after: { id: 1 } }]);
  pending = false;
  first.resolve([]);
  await view.ready;
  assert.deepEqual(view.getSnapshot(), [{ id: 1 }]);
  notify();
  await setImmediate();
  await client.read(table.limit(1));
  assert.equal(listeners.size, 1);
  notify();
  client.dispose();
  assert.equal(listeners.size, 0);
});

test("a failed subscription cannot leave an unreadable cache entry", async () => {
  const { source, table } = fixture();
  const client = createSyncClient();
  assert.throws(
    () =>
      client.preload(
        defineTable({
          ...source,
          subscribe() {
            throw Error("closed");
          },
        }),
      ),
    /closed/,
  );
  assert.deepEqual(await client.read(table), []);
  assert.throws(() => table.where("id", "=", NaN), /finite/);
  assert.throws(() => table.limit(0), /positive/);
  client.dispose();
});

test("a commit can recover a failed cold read, even if the first retry also fails", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const { source, commit } = fixture();
  let attempts = 0;
  const table = defineTable({
    ...source,
    read() {
      if (++attempts <= 2) throw Error("locked");
      return source.read();
    },
  });
  const view = client.preload(table);
  await assert.rejects(view.ready, /locked/);
  commit([{ after: { id: 1 } }]);
  await assert.rejects(view.ready, /locked/);
  commit([{ after: { id: 2 } }]);
  await view.ready;
  assert.deepEqual(view.getSnapshot(), [{ id: 1 }, { id: 2 }]);
});

test("a delayed notification already present in the initial snapshot cannot duplicate or displace a row", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const { table, listeners, reads } = fixture([{ id: 2 }]);
  const page = client.preload(table);
  await page.ready;
  const [notify] = listeners;
  notify([{ after: { id: 2 } }]);
  await setImmediate();
  notify([{ before: { id: 1 } }]);
  await setImmediate();
  assert.deepEqual(page.getSnapshot(), [{ id: 2 }]);
  assert.equal(reads(), 3);
});

test("a table feed routes one transaction once per matching query, even offline", async () => {
  let emit;
  let stops = 0;
  const client = createSyncClient({
    subscribeTables(listener) {
      emit = listener;
      return () => stops++;
    },
  });
  let reads = 0;
  const table = defineTable({
    name: "orders",
    primaryKey: "id",
    observes: ["lines"],
    read: () => [{ id: ++reads }],
  });
  const view = client.preload(table);
  await view.ready;
  client.disconnect();
  emit(["unrelated"]);
  assert.equal(reads, 1);
  emit(["orders", "lines"]);
  await setImmediate();
  assert.deepEqual(view.getSnapshot(), [{ id: 2 }]);
  client.dispose();
  client.dispose();
  assert.equal(stops, 1);
});

test("one native batch patches full rows and reloads only affected derived views", async (t) => {
  let commit;
  const client = createSyncClient({
    subscribeTables(listener) {
      commit = listener;
      return () => {};
    },
  });
  t.after(() => client.dispose());
  let reads = 0;
  let reports = 0;
  let snapshots = 0;
  const before = { id: 1, done: false };
  const after = { id: 1, done: true };
  const page = client.preload(
    defineTable({
      name: "jobs",
      primaryKey: "id",
      read: () => {
        reads++;
        return [before];
      },
      isRow: (row) => Number.isSafeInteger(row.id) && typeof row.done === "boolean",
    }).where("done", "=", false),
  );
  const ids = client.preload(
    defineTable({
      name: "ids",
      primaryKey: "id",
      observes: [{ table: "jobs", columns: ["id"] }, "members"],
      read: () => [{ id: ++reports }],
    }),
  );
  const opaque = client.preload({
    key: "summary",
    dependencies: ["jobs"],
    load: () => ++snapshots,
  });
  await Promise.all([page.ready, ids.ready, opaque.ready]);
  const notify = async (changes, tables = ["jobs"]) => {
    commit(tables, { jobs: changes });
    await setImmediate();
  };
  await notify([{ before, after }]);
  assert.deepEqual(page.getSnapshot(), []);
  assert.deepEqual([reads, reports, snapshots], [1, 1, 2]);
  await notify([{ before: after, after: before }], ["jobs", "members"]);
  assert.deepEqual(page.getSnapshot(), [before]);
  assert.equal(reports, 2);
  await notify([{ before }]);
  await notify([{ after: before }]);
  assert.deepEqual(page.getSnapshot(), [before]);
  assert.deepEqual([reads, reports], [1, 4]);
  // Missing or invalid images cannot be applied as a partial transaction.
  for (const batch of [
    undefined,
    [],
    [{}],
    [{ before: { id: 1 }, after }],
    [{ before, after: { id: 1 } }],
    [{ before: { done: false }, after }],
    [{ before, after: { done: true } }],
  ]) {
    await notify(batch);
  }
  await notify([{ before, after: { ...after, id: 2 } }]);
  await notify([], ["ids"]);
  assert.equal(reports, 11);
  assert.equal(reads, 8);
});

test("edits that preserve rank update tied rows without mutating the previous window", async (t) => {
  const client = createSyncClient();
  t.after(() => client.dispose());
  const rows = [3, 2, 1].map((id) => ({ id, price: 4 }));
  const { table, commit, reads } = fixture(Object.freeze(rows));
  const view = client.preload(table.orderBy("price").limit(2));
  await view.ready;
  const old = view.getSnapshot();
  const changes = old.map((before) => ({ before, after: { ...before, active: true } }));
  commit(changes);
  await setImmediate();
  assert.deepEqual(old, [rows[2], rows[1]]);
  assert.deepEqual(
    view.getSnapshot(),
    changes.map((change) => change.after),
  );
  assert.equal(reads(), 1);
});
