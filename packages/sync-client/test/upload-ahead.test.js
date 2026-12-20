import assert from "node:assert/strict";
import test from "node:test";
import { createRelayAdapter } from "../src/index.ts";

const packet = (i) => ({ id: i.toString(16).padStart(24, "0"), body: "ab".repeat(32) });

function fixture({ uploadAhead = true, count = 68, fail, response, seek } = {}) {
  const queued = Array.from({ length: count }, (_, i) => packet(i + 1));
  const calls = [];
  const log = new Map();
  let cursor = 0;
  const status = () => ({ cursor, pending: queued.length, conflicts: 0 });
  const relay = createRelayAdapter({
    url: "https://example.test/v1/changes",
    token: "a".repeat(64),
    uploadAhead,
    store: {
      status,
      pending: (limit) => ({ cursor, packets: queued.slice(0, limit) }),
      pendingAfter(id, limit) {
        seek?.();
        const start = queued.findIndex((row) => row.id === id) + 1;
        assert(start > 0);
        return { cursor, packets: queued.slice(start, start + limit) };
      },
      apply(next, { id }) {
        fail?.(next);
        assert.equal(next, cursor + 1);
        assert.equal(id, queued.shift().id);
        cursor = next;
        return { changed: [] };
      },
    },
    async fetch(_, request) {
      const body = JSON.parse(request.body);
      calls.push({ ...body, signal: request.signal, local: cursor });
      for (const row of body.packets) log.set(row.id, row);
      const changes = [...log.values()].slice(body.cursor).map(({ id, body: bytes }, i) => ({
        cursor: body.cursor + i + 1,
        id,
        verdict: "accepted",
        ...(body.packets.some((row) => row.id === id) ? { echo: true } : { body: bytes }),
      }));
      const result = Response.json({ delta: 1, head: body.cursor + changes.length, changes });
      return response?.(calls.length, result) ?? result;
    },
  });
  const step = (signal = AbortSignal.timeout(3000)) => relay.step(false, signal);
  return { queued, calls, status, step };
}

test("one upload overlaps replay, without waiting for it or retiring appended grades", async () => {
  const gate = Promise.withResolvers();
  const { queued, step, calls } = fixture({
    response: (i, result) => (i === 2 ? gate.promise.then(() => result) : result),
  });
  assert.equal((await step()).pending, 4);
  assert.deepEqual(
    calls.map(({ cursor, local }) => [cursor, local]),
    [
      [0, 0],
      [64, 0],
    ],
  );
  queued.push(packet(69));
  gate.resolve();
  assert.equal((await step()).pending, 1);
  assert.equal(calls.length, 2);
  assert.equal((await step()).pending, 0);
  assert.deepEqual(calls[2].packets, [packet(69)]);
});

test("a partial commit cancels the buffered upload and retries from the durable cursor", async () => {
  let blocked = true;
  const { calls, step } = fixture({
    fail(next) {
      if (blocked && next === 12) throw Error("disk full");
    },
  });
  assert.equal((await step()).cursor, 11);
  assert(calls[1].signal.aborted);
  blocked = false;
  assert.equal((await step()).cursor, 68);
  assert.equal(calls[2].cursor, 11);
  assert.deepEqual(calls[2].packets, calls[1].packets);
});

test("an expired or mismatched upload never supplies the next receipt", async () => {
  for (const cancel of [false, true]) {
    const { queued, step, calls } = fixture();
    const controller = new AbortController();
    await step(controller.signal);
    if (cancel) controller.abort();
    else queued[0] = { ...queued[0], body: "cd".repeat(32) };
    await step();
    assert(calls[1].signal.aborted);
    assert.equal(calls.length, 3);
    assert.equal(calls[2].cursor, 64);
  }
});

test("denial belongs to the next step and leaves its outbox intact", async () => {
  const { step, status } = fixture({
    response: (i) => (i === 2 ? new Response(null, { status: 401 }) : undefined),
  });
  assert.equal((await step()).cursor, 64);
  assert.equal((await step()).accessDenied, true);
  assert.deepEqual(status(), { cursor: 64, pending: 4, conflicts: 0 });
});

test("short tails, disabled pipelining and failed seeks leave replay alone", async () => {
  for (const options of [
    { count: 65 },
    { uploadAhead: false },
    {
      seek: () => {
        throw Error("busy");
      },
    },
  ]) {
    const { calls, step } = fixture(options);
    assert.equal((await step()).cursor, 64);
    assert.equal(calls.length, 1);
    assert.equal((await step()).pending, 0);
  }
});

test("cancellation during the host yield leaves the next batch on disk", async () => {
  const { createUploadWindow } = await import("../src/relay/upload-window.ts");
  const pendingAfter = () => assert.fail("seek after cancellation");
  const uploads = createUploadWindow({ pendingAfter });
  const packets = Array.from({ length: 64 }, (_, i) => packet(i + 1));
  uploads.stored(packets, packets.length);
  const stop = new AbortController();
  const work = uploads.pipeline({ packets, cursor: 0 }, packets, {}, stop.signal, false);
  stop.abort();
  await work;
  assert.equal(uploads.head, packets.length);
});

test("hosts without setImmediate still replay and pipeline full pages", async () => {
  const original = globalThis.setImmediate;
  try {
    globalThis.setImmediate = undefined;
    const { step, calls } = fixture();
    assert.equal((await step()).cursor, 64);
    assert.equal(calls.length, 2);
    assert.equal((await step()).pending, 0);
  } finally {
    globalThis.setImmediate = original;
  }
});

test("replacing the upload receipt while seeking cannot stage an obsolete batch", async () => {
  const { createUploadWindow } = await import("../src/relay/upload-window.ts");
  const packets = Array.from({ length: 64 }, (_, i) => packet(i + 1));
  const uploads = createUploadWindow({
    pendingAfter() {
      uploads.stored(packets, 64, "new");
      return { cursor: 0, packets: [packet(65), packet(66)] };
    },
  });
  uploads.stored(packets, 64, "old");
  let staged = false;
  const ahead = {
    start() {
      staged = true;
    },
  };
  await uploads.pipeline(
    { cursor: 0, packets },
    packets,
    ahead,
    new AbortController().signal,
    false,
  );
  assert.equal(staged, false);
  assert.deepEqual(uploads.receipt, { cursor: 64, checkpoint: "new" });
});
