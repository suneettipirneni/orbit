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
