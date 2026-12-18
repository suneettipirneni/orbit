import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

const before = { cursor: 7, pending: 1, conflicts: 0 };
const after = { cursor: 8, pending: 0, conflicts: 0 };

for (const localFirst of [false, true]) {
  test(
    "another session retires an upload while our request is open, local first " + localFirst,
    async (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const network = Promise.withResolvers();
      const local = Promise.withResolvers();
      let progress, signal;
      let changes = 0,
        reads = 0,
        steps = 0;
      const client = createSyncClient();
      t.after(() => client.dispose());
      client.connect({
        subscribe(_wake, _online, _visible, notify) {
          progress = notify;
          return () => {};
        },
        async local() {
          return ++reads === 1 ? before : local.promise;
        },
        async step(_wait, current) {
          signal = current;
          steps++;
          return network.promise;
        },
        changed: () => changes++,
      });
      t.mock.timers.tick(0);
      await setImmediate();
      assert.equal(client.getSnapshot().pending, 1);
      progress();
      assert(!signal.aborted);
      assert.equal(reads, 2);
      // The response reports the old pending count. Whether it lands
      // before or after the local read, cursor 8 must win.
      if (localFirst) {
        local.resolve(after);
        await setImmediate();
      }
      network.resolve({ ...before, changed: false, more: false });
      await setImmediate();
      local.resolve(after);
      await setImmediate();
      assert.equal(client.getSnapshot().pending, 0);
      assert.equal(client.getSnapshot().cursor, 8);
      assert.equal(client.getSnapshot().revision, 0);
      assert.equal(steps, 1);
      assert.equal(changes, 0);
    },
  );
}

test("a shared commit resolves an exact upload receipt even when transfers are paused", async (t) => {
  const operationId = "a".repeat(24);
  let progress;
  let recorded = false;
  let reads = 0,
    steps = 0;
  const client = createSyncClient({
    paused: true,
    async uploadStatus(id) {
      return recorded
        ? { operationId: id, state: "recorded", cursor: 8 }
        : { operationId: id, state: "pending" };
    },
  });
  t.after(() => client.dispose());
  const stop = client.connect({
    subscribe(_wake, _online, _visible, notify) {
      progress = notify;
      return () => {};
    },
    async local() {
      reads++;
      return recorded ? after : before;
    },
    async step() {
      steps++;
      return null;
    },
  });
  await setImmediate();
  const receipt = client.whenUploaded(operationId, { signal: AbortSignal.timeout(2000) });
  assert.match(client.pendingNotice.getSnapshot(), /Sync paused/);
  recorded = true;
  progress();
  assert.equal((await receipt).cursor, 8);
  assert.equal(client.pendingNotice.getSnapshot(), "");
  assert.equal(client.getSnapshot().lastSync, 0);
  assert.equal(steps, 0);
  stop();
  progress();
  assert.equal(reads, 2);
});

test("an unlinked profile ignores shared progress after discovery", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let progress;
  let reads = 0;
  const client = createSyncClient();
  t.after(() => client.dispose());
  client.connect({
    requireLocalLink: true,
    subscribe(_wake, _online, _visible, notify) {
      progress = notify;
      return () => {};
    },
    async local() {
      reads++;
      return null;
    },
    step: () => assert.fail("Unexpected network request"),
  });
  t.mock.timers.tick(0);
  await setImmediate();
  progress();
  assert.equal(reads, 1);
});

test("a delayed count read cannot publish into a replacement session", async (t) => {
  let progress;
  const late = Promise.withResolvers();
  const client = createSyncClient({ paused: true });
  t.after(() => client.dispose());
  let first = true;
  client.connect({
    subscribe(_wake, _online, _visible, notify) {
      progress = notify;
      return () => {};
    },
    async local() {
      if (!first) return late.promise;
      first = false;
      return before;
    },
    step: async () => null,
  });
  await setImmediate();
  progress();
  client.connect({ local: async () => before, step: async () => null });
  late.resolve(after);
  await setImmediate();
  assert.equal(client.getSnapshot().cursor, 7);
  assert.equal(client.getSnapshot().pending, 1);
});

test("shared changes update only dependent readers without echoing or resuming", async (t) => {
  const notify = {};
  const reads = { collection: 0, media: 0, photo: 0, song: 0 };
  const client = createSyncClient({ paused: true });
  t.after(() => client.dispose());
  function channel(scope) {
    return {
      subscribe(_wake, _online, _visible, progress) {
        notify[scope] = progress;
        return () => {};
      },
      local: async () => before,
      step: () => assert.fail("notification started a transfer"),
      changed: () => assert.fail("notification echoed to its sender"),
    };
  }
  const disconnect = client.connect({ ...channel("collection"), media: channel("media") });
  for (const key of Object.keys(reads)) {
    const handle = client.preload({ key, dependencies: [key], load: () => ++reads[key] });
    handle.subscribe(() => {});
    await handle.ready;
  }
  const keys = ["photo"];
  notify.media({ keys });
  keys.push("song");
  await setImmediate();
  const first = client.media.getSnapshot();
  assert.deepEqual(first.keys, ["photo"]);
  assert.equal(first.lastSync, 0);
  notify.media({ keys: ["photo"] });
  await setImmediate();
  assert.equal(client.media.getSnapshot().revision, first.revision + 1);
  assert.equal(client.media.getSnapshot().cursor, first.cursor);
  assert.deepEqual(reads, { collection: 1, media: 3, photo: 3, song: 1 });

  notify.collection({ keys: [], activeChanged: false });
  await setImmediate();
  assert.equal(client.getSnapshot().activeRevision, 0);
  notify.collection({ keys: ["collection"] });
  await setImmediate();
  assert.equal(client.getSnapshot().activeRevision, client.getSnapshot().revision);
  assert.deepEqual(reads, { collection: 3, media: 3, photo: 3, song: 1 });
  disconnect();
  notify.media({ keys: ["song"] });
  await setImmediate();
  assert.equal(reads.song, 1);
});

for (const cursor of [7, 8]) {
  test("an old media poll cannot undo a shared download at cursor " + cursor, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const poll = Promise.withResolvers();
    const client = createSyncClient();
    t.after(() => client.dispose());
    let progress;
    let local = { ...before, seedRemaining: 1 };
    client.connect({
      step: async () => null,
      media: {
        subscribe(_wake, _online, _visible, notify) {
          progress = notify;
          return () => {};
        },
        local: async () => local,
        step: () => poll.promise,
      },
    });
    t.mock.timers.tick(0);
    await setImmediate();
    assert.equal(client.media.getSnapshot().seedRemaining, 1);
    const stale = local;
    local = { ...before, cursor, seedRemaining: 0 };
    progress({ keys: ["media:photo"] });
    await setImmediate();
    assert.equal(client.media.getSnapshot().seedRemaining, 0);
    poll.resolve({ ...stale, changed: false, more: false });
    await setImmediate();
    assert.equal(client.media.getSnapshot().cursor, cursor);
    assert.equal(client.media.getSnapshot().seedRemaining, 0);
  });
}
