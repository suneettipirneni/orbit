import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../src/index.js";

test("offline reviews respect backoff and a network change reconnects immediately", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let attempts = 0,
    pending = 0,
    written,
    online;
  const page = () => ({ cursor: 1, pending, conflicts: 0, changed: false, more: false });
  client.connect({
    subscribe(onWrite, onOnline) {
      written = onWrite;
      online = onOnline;
      return () => {};
    },
    local: async () => page(),
    async step() {
      if (++attempts <= 2) throw Error("Offline");
      pending = 0;
      return { ...page(), cursor: 2 };
    },
  });
  const tick = async (ms) => {
    t.mock.timers.tick(ms);
    await Promise.resolve();
  };
  await tick(0);
  assert(client.getSnapshot().offline);
  for (let i = 0; i < 20; i++) {
    await client.mutate(() => ++pending);
    written();
    await tick(10);
  }
  assert.equal(client.getSnapshot().pending, 20);
  assert.equal(attempts, 1);
  // The first deadline falls between 750 and 1,250 ms. The second
  // should be superseded by the browser's online event.
  await tick(1100);
  assert.equal(attempts, 2);
  online();
  await tick(0);
  assert.equal(attempts, 3);
  assert.equal(client.getSnapshot().offline, false);
  assert.equal(client.getSnapshot().pending, 0);
});
