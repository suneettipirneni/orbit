import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../src/index.js";

// No failed connection is required. A request that hasn't returned yet
// is enough to hide local progress if the client only reads on errors.
function stalled(t, initial = 0) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let pending = initial;
  let reads = 0;
  const calls = [];
  const page = (cursor = 1) => ({ cursor, pending, conflicts: 0, changed: false, more: false });
  client.connect({
    async local() {
      reads++;
      return page();
    },
    step() {
      const task = Promise.withResolvers();
      calls.push(task);
      return task.promise;
    },
  });
  async function tick(ms) {
    t.mock.timers.tick(ms);
    await Promise.resolve();
  }
  return {
    client,
    calls,
    tick,
    reads: () => reads,
    save: () => client.mutate(() => ++pending),
    confirm(cursor) {
      pending = 0;
      calls.at(-1).resolve(page(cursor));
    },
  };
}

test("a hung first exchange still exposes fresh local counts without polling the owner per edit", async (t) => {
  const { client, calls, tick, save, reads } = stalled(t);
  await tick(0);
  for (let i = 1; i <= 3; i++) assert.equal(await save(), i);
  await tick(200);
  assert.equal(client.getSnapshot().pending, 3);
  assert.equal(client.getSnapshot().lastSync, 0);
  assert.equal(client.getSnapshot().offline, false);
  assert.equal(reads(), 2);
  assert.equal(calls.length, 1);
});

test("quick confirmations stay silent and avoid an extra local read", async (t) => {
  const { client, tick, save, confirm, reads } = stalled(t);
  const changes = [];
  client.pendingNotice.subscribe(() => changes.push(client.pendingNotice.getSnapshot()));
  await save();
  await tick(0);
  confirm(2);
  await tick(0);
  await tick(12000);
  assert.equal(reads(), 1);
  assert.deepEqual(changes, []);
});

test("later writes and a stale page cannot reset the notice deadline or retire a grade", async (t) => {
  const { client, calls, tick, save, confirm } = stalled(t);
  await tick(0);
  await save();
  await tick(150);
  await tick(8000);
  await save();
  await tick(200);
  calls[0].resolve({ cursor: 1, pending: 0, conflicts: 0, changed: false, more: false });
  await tick(0);
  assert.equal(client.getSnapshot().pending, 2);
  await tick(1700);
  assert.equal(client.pendingNotice.getSnapshot(), "");
  await tick(100);
  assert.equal(client.pendingNotice.getSnapshot(), "Syncing · 2 changes saved on this device");
  confirm(3);
  await tick(0);
  assert.equal(client.pendingNotice.getSnapshot(), "");
});

test("a large restored outbox stays visible as it drains without touching content", async (t) => {
  const { client, calls, tick } = stalled(t, 12);
  const changes = [];
  client.pendingNotice.subscribe(() => changes.push(client.pendingNotice.getSnapshot()));
  await tick(0);
  for (const [cursor, pending] of [
    [2, 1],
    [3, 1],
    [4, 0],
  ]) {
    calls.at(-1).resolve({ cursor, pending, conflicts: 0, changed: false, more: true });
    await tick(0);
    await tick(0);
  }
  assert.deepEqual(changes, [
    "Syncing · 12 changes saved on this device",
    "Syncing · One change saved on this device",
    "",
  ]);
  assert.equal(client.getSnapshot().revision, 0);
});

test("dispose cancels the pending notice and ignores a late completion", async (t) => {
  const { client, tick, confirm } = stalled(t, 1);
  await tick(0);
  client.dispose();
  confirm(2);
  await tick(20000);
  assert.equal(client.pendingNotice.getSnapshot(), "");
  assert.equal(client.getSnapshot().lastSync, 0);
});

test("a canceled native idle poll reports saved work without claiming a successful sync", async (t) => {
  const { client, calls, tick } = stalled(t, 10);
  await tick(0);
  calls[0].resolve({
    cursor: 1,
    pending: 11,
    conflicts: 0,
    changed: false,
    more: true,
    interrupted: true,
  });
  await tick(0);
  assert.equal(client.getSnapshot().lastSync, 0);
  assert.equal(client.pendingNotice.getSnapshot(), "Syncing · 11 changes saved on this device");
  await tick(0);
  calls[1].reject(Error("Network unavailable"));
  await tick(0);
  assert.equal(client.pendingNotice.getSnapshot(), "Offline · 11 changes saved on this device");
  client.syncNow();
  await tick(0);
  calls[2].resolve({
    cursor: 1,
    pending: 11,
    conflicts: 0,
    changed: false,
    more: false,
    accessDenied: true,
  });
  await tick(0);
  assert.equal(client.pendingNotice.getSnapshot(), "");
  assert.equal(client.getSnapshot().lastSync, 0);
  assert.equal(client.getSnapshot().pending, 11);
});

test("an unlinked profile does not check an absent outbox on every grade", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  t.after(() => client.dispose());
  let reads = 0;
  client.connect({
    async local() {
      reads++;
      return null;
    },
    async step() {
      return null;
    },
  });
  t.mock.timers.tick(0);
  await Promise.resolve();
  for (let i = 0; i < 5; i++) {
    await client.mutate(() => i);
    t.mock.timers.tick(250);
  }
  assert.equal(reads, 1);
  assert.equal(client.pendingNotice.getSnapshot(), "");
});
