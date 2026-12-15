import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

const current = { cursor: 1, pending: 0, conflicts: 0, changed: false, more: false };

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const listeners = new Set();
  function subscribe(_wake, _online, visible) {
    listeners.add(visible);
    return () => listeners.delete(visible);
  }
  const tick = async (ms = 0) => {
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  const show = () => listeners.forEach((visible) => visible());
  return { client, tick, subscribe, show };
}

test("returning to a window retries just the failed stream and preserves a healthy poll", async (t) => {
  const { client, tick, subscribe, show } = setup(t);
  const attempts = [];
  let mediaPoll;
  client.connect({
    subscribe,
    async step(wait) {
      attempts.push(wait);
      if (attempts.length === 1) throw Error("Missed connection");
      return current;
    },
    media: {
      subscribe,
      async step(wait, signal) {
        if (!wait) return current;
        mediaPoll = signal;
        return new Promise(() => {});
      },
    },
  });
  await tick();
  await tick(20);
  assert(client.getSnapshot().offline);
  assert(!client.media.getSnapshot().offline);
  show();
  show();
  await tick();
  assert.deepEqual(attempts, [false, false]);
  assert(!client.getSnapshot().offline);
  assert.equal(mediaPoll.aborted, false);
  // Don't convert the upcoming long poll into a third immediate pull.
  show();
  await tick();
  assert.equal(attempts.length, 2);
  await tick(20);
  assert.deepEqual(attempts, [false, false, true]);
});

for (const reason of ["pause", "upgrade", "access"]) {
  test(`returning to a window respects ${reason}`, async (t) => {
    const { client, tick, subscribe, show } = setup(t);
    let attempts = 0;
    client.connect({
      subscribe,
      async step() {
        attempts++;
        if (reason === "pause") throw Error("Network unavailable");
        if (reason === "upgrade") return { ...current, updateRequired: "server" };
        return { ...current, accessDenied: true };
      },
    });
    await tick();
    assert(client.getSnapshot().offline);
    if (reason === "pause") client.setPaused(true);
    show();
    await tick(59999);
    assert.equal(attempts, 1);
    if (reason === "upgrade") {
      await tick(1);
      assert.equal(attempts, 2);
    }
  });
}
