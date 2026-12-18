import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

const saved = { cursor: 1, pending: 0, conflicts: 0, changed: false, more: false };

// Keep the first upload unresolved until the host has told us about a
// new connection. A simulated clock lets us distinguish an immediate
// second attempt from the shortest retry delay (750 ms).
function uploading(t, second = async () => saved) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const first = Promise.withResolvers();
  const attempts = [];
  const events = {};
  client.connect({
    subscribe(written, online) {
      Object.assign(events, { written, online });
      return () => {};
    },
    step(wait, signal) {
      attempts.push({ wait, signal });
      return attempts.length === 1 ? first.promise : second();
    },
  });
  async function tick(ms = 0) {
    t.mock.timers.tick(ms);
    await setImmediate();
  }
  return { client, attempts, events, first, tick };
}

test("a reconnect during an upload survives its late failure exactly once", async (t) => {
  const { client, attempts, events, first, tick } = uploading(t);
  const offline = [];
  client.subscribe(() => offline.push(client.getSnapshot().offline));
  await tick();
  for (let i = 0; i < 8; i++) events.online();
  events.written();
  await tick();
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].signal.aborted, false);
  first.reject(Error("Old socket closed"));
  await tick();
  await tick();
  assert.deepEqual(
    attempts.map((a) => a.wait),
    [false, false],
  );
  assert.equal(client.getSnapshot().cursor, 1);
  assert(!offline.includes(true), "A stale failure flashed an offline warning");
  await tick(20);
  assert.deepEqual(
    attempts.map((a) => a.wait),
    [false, false, true],
  );
});

test("a failed replacement connection resumes backoff even as edits arrive", async (t) => {
  const { client, attempts, events, first, tick } = uploading(t, async () => {
    throw Error("Still offline");
  });
  await tick();
  client.syncNow();
  first.reject(Error("Old socket closed"));
  await tick();
  await tick();
  assert.equal(attempts.length, 2);
  assert(client.getSnapshot().offline);
  events.written();
  await tick(749);
  assert.equal(attempts.length, 2);
  await tick(501);
  assert.equal(attempts.length, 3);
});

test("a reconnect cannot override an access decision on the active request", async (t) => {
  const { client, attempts, events, first, tick } = uploading(t);
  await tick();
  events.online();
  first.resolve({ ...saved, accessDenied: true });
  await tick();
  await tick(60000);
  assert(client.getSnapshot().accessDenied);
  assert.equal(attempts.length, 1);
});

test("a status subscriber can retry synchronously when the failure is published", async (t) => {
  const { client, attempts, first, tick } = uploading(t);
  client.subscribe(() => {
    if (client.getSnapshot().offline) client.syncNow();
  });
  await tick();
  first.reject(Error("Disconnected"));
  await tick();
  await tick();
  assert.equal(attempts.length, 2);
  assert.equal(client.getSnapshot().cursor, 1);
});

test("a timer already handed to the host cannot start a transfer after disconnect", (t) => {
  // Simulate a host that has already put the callback on its event
  // queue when the profile detaches. Clearing the timer is too late.
  let queued;
  t.mock.method(globalThis, "setTimeout", (callback) => {
    queued = callback;
    return 1;
  });
  const client = createSyncClient();
  t.after(() => client.dispose());
  const step = t.mock.fn(async () => saved);
  client.connect({ step });
  client.disconnect();
  queued();
  assert.equal(step.mock.callCount(), 0);
});

test("a write during receipt publication sends immediately before the next idle poll", async (t) => {
  const { client, attempts, events, first, tick } = uploading(t);
  const unsubscribe = client.subscribe(() => {
    if (client.getSnapshot().cursor !== 1) return;
    unsubscribe();
    // A host can persist a dependent edit as soon as it sees confirmation.
    // A burst of signals must still lead to just one non-waiting exchange.
    events.written();
    events.written();
  });
  await tick();
  first.resolve(saved);
  await tick();
  await tick();
  assert.deepEqual(
    attempts.map(({ wait }) => wait),
    [false, false],
  );
  await tick(20);
  assert.deepEqual(
    attempts.map(({ wait }) => wait),
    [false, false, true],
  );
});
