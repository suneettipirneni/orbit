import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createProfilePause, createSyncClient } from "../src/index.ts";

function setup(t, storage) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient();
  const control = createProfilePause(storage);
  let calls = 0;
  const step = async () => {
    calls++;
    return new Promise(() => {});
  };
  const attach = () => control.connect(client, { step, media: { step } });
  const close = attach();
  t.after(() => {
    close();
    client.dispose();
  });
  return {
    control,
    client,
    attach,
    close,
    async calls() {
      await setImmediate();
      t.mock.timers.tick(0);
      return calls;
    },
  };
}

test("a delayed preference blocks both streams but never delays local work", async (t) => {
  const disk = Promise.withResolvers();
  let value = true;
  const { control, client, calls } = setup(t, {
    async read() {
      await disk.promise;
      return value;
    },
    async write(paused) {
      value = paused;
    },
  });
  assert.equal(await client.mutate((x) => x + 1, 1), 2);
  assert.equal(await calls(), 0);
  disk.resolve();
  assert.equal(await calls(), 0);
  assert.equal(control.getSnapshot(), "paused");
  await control.setPaused(false);
  assert.equal(await calls(), 2);
});

test("a late setting read or detached tab callback cannot resume the current profile", async (t) => {
  const old = Promise.withResolvers();
  let reads = 0;
  const listeners = [];
  const { control, attach, close, calls } = setup(t, {
    read: async () => (++reads === 1 ? old.promise : true),
    subscribe(refresh) {
      listeners.push(refresh);
      return () => {};
    },
  });
  listeners[0]();
  assert.equal(await calls(), 0);
  assert.equal(control.getSnapshot(), "paused");
  old.resolve(false);
  assert.equal(await calls(), 0);
  const release = attach();
  close();
  listeners[0]();
  assert.equal(await calls(), 0);
  assert.equal(reads, 3);
  release();
});

test("lost pause and resume replies are checked on disk before either loop resumes", async (t) => {
  let saved = false;
  const { control, client, calls } = setup(t, {
    read: async () => saved,
    async write(paused) {
      saved = paused;
      throw Error("lost reply");
    },
  });
  assert.equal(await calls(), 2);
  await control.setPaused(true);
  assert.equal(control.getSnapshot(), "error");
  assert.equal(client.paused.getSnapshot(), true);
  control.retry();
  await setImmediate();
  assert.equal(control.getSnapshot(), "paused");
  await control.setPaused(false);
  assert.equal(client.paused.getSnapshot(), true);
  control.retry();
  await setImmediate();
  assert.equal(control.getSnapshot(), "running");
  assert.equal(client.paused.getSnapshot(), false);
});

test("a malformed preference never silently enables a relay", async (t) => {
  const { control, calls } = setup(t, { read: async () => "false" });
  assert.equal(await calls(), 0);
  assert.equal(control.getSnapshot(), "error");
});

test("a remount during a save waits for the owner's decision before attaching", async (t) => {
  const save = Promise.withResolvers();
  let value = true;
  const { control, attach, close, calls } = setup(t, {
    read: async () => value,
    async write(next) {
      await save.promise;
      value = next;
    },
  });
  assert.equal(await calls(), 0);
  const resume = control.setPaused(false);
  const release = attach();
  close();
  assert.equal(await calls(), 0);
  save.resolve();
  await resume;
  assert.equal(await calls(), 2);
  release();
});

test("an unpaired profile does not save a pause preference", async (t) => {
  const write = t.mock.fn();
  const { control } = setup(t, { read: async () => null, write });
  await setImmediate();
  assert.equal(control.getSnapshot(), "unpaired");
  await control.setPaused(true);
  await control.setPaused(false);
  assert.equal(write.mock.callCount(), 0);
});
