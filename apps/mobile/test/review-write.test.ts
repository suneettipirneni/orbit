import { equal } from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { collection } from "@orbit/study-sync";
import { createSyncClient } from "@orbit/sync-client";
import { reviewWrite } from "../src/review-write.ts";

test("local reviews refresh the covered library without focus or sync", async (t) => {
  let commit!: (names: readonly string[]) => void;
  const client = createSyncClient({
    subscribeTables(listener) {
      commit = listener;
      return () => {};
    },
  });
  t.after(() => client.dispose());
  let available = 3;
  const library = client.preload(
    collection.queryOptions({ key: ["library"], load: async () => available }),
  );
  await library.ready;
  equal(library.getSnapshot(), 3);

  await client.mutate(
    () => {
      available--;
      commit(["revlog", "cards"]);
    },
    undefined,
    reviewWrite,
  );
  await setImmediate();
  equal(library.getSnapshot(), 2);

  // A peer replay reaches the exact same view without a JS mutation.
  available++;
  commit(["cards"]);
  await setImmediate();
  equal(library.getSnapshot(), 3);
});
