import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { automaticSync } from "../src/native/sync/automatic.ts";

// Advance the clock independently of the serial worker queue. This lets
// the test replace a collection between a timer firing and its callback.
function session(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"] });
  const queue: (() => void)[] = [];
  const events: string[] = [];
  const controller = {
    busy: false,
    mediaInterval: () => 2,
    startAutomatic() {
      events.push("startup");
    },
    startMedia() {
      events.push("media");
    },
    async prepareQuit({ allowAutomatic = true } = {}) {
      events.push(allowAutomatic ? "auto quit" : "drain");
    },
  };
  let current: typeof controller | undefined = controller;
  const sync = automaticSync(
    true,
    () => current,
    (work) => queue.push(work),
  );
  return {
    sync,
    events,
    controller,
    replace(next?: typeof controller) {
      current = next;
    },
    flush() {
      for (const work of queue.splice(0)) work();
    },
  };
}

test("startup runs once and periodic media respects its interval, busy state and quit", async (t) => {
  const { sync, events, controller, flush } = session(t);
  sync.libraryReady();
  sync.libraryReady();
  t.mock.timers.tick(60_000);
  flush();
  assert.deepEqual(events, ["startup"]);
  controller.busy = true;
  t.mock.timers.tick(60_000);
  flush();
  controller.busy = false;
  t.mock.timers.tick(60_000);
  flush();
  assert.deepEqual(events, ["startup", "media"]);
  t.mock.timers.tick(120_000);
  await sync.prepareQuit();
  flush();
  assert.deepEqual(events, ["startup", "media", "auto quit"]);
  assert(sync.backupOnClose);
});

test("queued timers cannot run against a replacement or fall back from Orbit", (t) => {
  const { sync, events, controller, replace, flush } = session(t);
  sync.libraryReady();
  t.mock.timers.tick(120_000);
  replace({ ...controller });
  flush();
  assert.deepEqual(events, []);
  t.mock.timers.tick(60_000);
  flush();
  assert.deepEqual(events, ["media"]);
  replace();
  t.mock.timers.tick(120_000);
  flush();
  sync.afterDownload();
  assert.deepEqual(events, ["media"]);
});

test("restore suppresses queued and future automatic work while draining manual jobs", async (t) => {
  const { sync, events, flush } = session(t);
  sync.libraryReady();
  t.mock.timers.tick(120_000);
  sync.backupRestored();
  flush();
  sync.libraryReady();
  sync.afterDownload();
  t.mock.timers.tick(600_000);
  flush();
  await sync.prepareQuit();
  assert.deepEqual(events, ["drain"]);
  assert(!sync.backupOnClose);
});
