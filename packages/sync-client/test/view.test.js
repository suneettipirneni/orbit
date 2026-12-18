import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient, defineTable, defineView } from "@orbit/sync-client";

test("a composite view retries a mixed read and publishes once for overlapping inputs", async (t) => {
  let notify;
  const client = createSyncClient({
    subscribeTables(listener) {
      notify = listener;
      return () => {};
    },
  });
  t.after(() => client.dispose());
  let version = 0;
  let reads = 0;
  const slow = Promise.withResolvers();
  const tasks = defineTable({
    name: "tasks",
    primaryKey: "id",
    async read() {
      reads++;
      const id = version;
      if (id === 1) await slow.promise;
      return [{ id }];
    },
  });
  const report = defineView(
    "report",
    [tasks, { dependencies: ["teams", "tasks"], load: () => version }, { load: () => true }],
    (rows, team, enabled) => enabled && [rows[0].id, team],
  );
  assert.deepEqual(report.dependencies, ["tasks", "teams"]);
  const page = client.preload(report);
  await page.ready;
  const seen = [];
  const stop = page.subscribe(() => seen.push(page.getSnapshot()));
  version++;
  notify(["tasks", "teams"]);
  await setImmediate();
  assert.equal(reads, 2);
  version++;
  notify(["teams"]);
  slow.resolve();
  await setImmediate();
  assert.equal(reads, 3);
  assert.deepEqual(seen, [[2, 2]]);
  stop();
});
