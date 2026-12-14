import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../src/index.js";

const page = { cursor: 1, pending: 0, conflicts: 0, more: false, changed: false };
function hold(signal) {
  return new Promise((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
  );
}

test(
  "a stalled attachment never blocks a local change or the collection loop",
  { timeout: 3000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const transfer = Promise.withResolvers();
    const pushed = Promise.withResolvers();
    let edited = false;
    const disconnect = client.connect({
      async step(wait, signal) {
        if (edited) pushed.resolve();
        return wait ? hold(signal) : page;
      },
      media: {
        async step(_, signal) {
          transfer.resolve(signal);
          return hold(signal);
        },
      },
    });
    const signal = await transfer.promise;
    assert.equal(await client.mutate(async () => (edited = true)), true);
    await pushed.promise;
    assert(!signal.aborted);
    disconnect();
    assert(signal.aborted);
  },
);

test(
  "only completed transfers invalidate media, leaving deck reads and sync subscribers alone",
  { timeout: 3000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const counts = { media: 0, decks: 0 };
    for (const key of Object.keys(counts)) {
      const handle = client.preload({ key, dependencies: [key], load: () => ++counts[key] });
      handle.subscribe(() => {});
      await handle.ready;
    }
    let collectionTicks = 0;
    client.subscribe(() => collectionTicks++);
    const installed = Promise.withResolvers();
    const revisions = [];
    client.media.subscribe(() => revisions.push(client.media.getSnapshot().revision));
    let chunk = 0;
    client.connect({
      step: (_, signal) => hold(signal),
      media: {
        async step(_, signal) {
          if (++chunk === 1) return { ...page, receiving: 1, more: true };
          if (chunk === 2) {
            assert.deepEqual(counts, { media: 1, decks: 1 });
            return { ...page, cursor: 2, receiving: 0, changed: true };
          }
          return hold(signal);
        },
        changed: installed.resolve,
      },
    });
    await installed.promise;
    assert.deepEqual(revisions, [0, 2]);
    assert.deepEqual(counts, { media: 2, decks: 1 });
    assert.equal(collectionTicks, 0);
  },
);
