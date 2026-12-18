import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

test("each changed page refreshes broad and matching queries once even with partial key hints", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const calls = { library: 0, detail: 0, both: 0, other: 0, artwork: 0 };
  const watch = (key, ...dependencies) =>
    client.preload({
      key,
      dependencies,
      load: () => ++calls[key],
    }).ready;
  await Promise.all([
    watch("library", "collection"),
    watch("detail", "notes:[1]"),
    watch("both", "collection", "notes:[1]"),
    watch("other", "notes:[2]"),
    watch("artwork", "media"),
  ]);

  // A custom adapter can identify the exact note without knowing
  // that a library reader also cares about every collection change.
  const pages = [
    { changed: true, keys: ["notes:[1]"] },
    { changed: false, keys: ["notes:[1]"] },
    { changed: true, keys: [] },
    { changed: true, keys: ["collection", "notes:[1]"] },
  ];
  let cursor = 0;
  client.connect({
    async step() {
      const page = pages[cursor++];
      return { ...page, cursor, pending: 0, conflicts: 0, more: true };
    },
  });
  async function next(library, detail) {
    t.mock.timers.tick(0);
    await setImmediate();
    assert.deepEqual(calls, { library, detail, both: library, other: 1, artwork: 1 });
  }
  await next(2, 2);
  await next(2, 2); // Receipt only, no visible rows changed.
  await next(3, 2); // Without a row hint, only the broad query matches.
  await next(4, 3);
});
