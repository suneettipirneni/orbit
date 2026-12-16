import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "@orbit/sync-client";
import { studyShelf } from "../src/queries.ts";

test("the offline shelf follows committed membership and private history in native order", async (t) => {
  let notify!: (tables: readonly string[]) => void;
  const client = createSyncClient({
    subscribeTables(listener) {
      notify = listener;
      return () => {};
    },
  });
  t.after(() => client.dispose());
  let reads = 0;
  const shelf = client.preload(
    studyShelf(async () => [
      { name: "Unsuspended today", count: ++reads },
      { id: "a", name: "Exam", count: 2 },
    ]),
  );
  const stop = shelf.subscribe(() => {});
  await shelf.ready;
  notify(["decks"]);
  await setImmediate();
  assert.equal(reads, 1);
  notify(["orbit_set_cards", "orbit_sets"]);
  await setImmediate();
  assert.deepEqual(
    shelf.getSnapshot()?.map((row) => [row.key, row.item.count]),
    [
      ["local:Unsuspended today", 2],
      ["id:a", 2],
    ],
  );
  notify(["timeline"]);
  await setImmediate();
  assert.equal(reads, 3);
  stop();
  notify(["cards"]);
  await setImmediate();
  assert.equal(reads, 3);
});

test("moving a due date leaves the mobile shelf alone, suspension reloads it", async (t) => {
  let notify!: (names: string[], rows: import("@orbit/sync-client").RowBatch) => void;
  const client = createSyncClient({
    subscribeTables(listener) {
      notify = listener;
      return () => {};
    },
  });
  t.after(() => client.dispose());
  let reads = 0;
  const page = client.preload(studyShelf(async () => [{ name: "Today", count: ++reads }]));
  const stop = page.subscribe(() => {});
  await page.ready;
  const before = { id: 1, nid: 2, ord: 0, queue: 2, due: 1 };
  notify(["cards", "revlog"], { cards: [{ before, after: { ...before, due: 9 } }] });
  await setImmediate();
  assert.equal(reads, 1);
  notify(["cards"], { cards: [{ before, after: { ...before, queue: -1 } }] });
  await setImmediate();
  assert.equal(reads, 2);
  stop();
});
