import test from "node:test";
import assert from "node:assert/strict";
import { createRelayAdapter } from "../src/index.ts";

function fixture({ failAt, response, onApply } = {}) {
  let cursor = 0;
  const uploads = [];
  const calls = [];
  const applied = [];
  const rows = Array.from({ length: 6 }, (_, i) => ({
    cursor: i + 1,
    id: String(i + 1).repeat(24),
    body: "ab".repeat(32),
    verdict: "accepted",
  }));
  const relay = createRelayAdapter({
    url: "https://example.test/v1/changes",
    token: "a".repeat(64),
    store: {
      status: () => ({ cursor, pending: uploads.length, conflicts: 0 }),
      pending: () => ({ cursor, packets: uploads.slice() }),
      apply(next) {
        onApply?.(next, calls);
        if (next === failAt && !applied.includes("failed")) {
          applied.push("failed");
          throw Error("disk full");
        }
        assert.equal(next, cursor + 1);
        applied.push(next);
        cursor = next;
        return { changed: ["cards"] };
      },
    },
    async fetch(_, request) {
      const body = JSON.parse(request.body);
      calls.push({ ...body, signal: request.signal });
      return (
        response?.(body, calls.length) ??
        Response.json({
          delta: 1,
          head: rows.length,
          changes: rows.slice(body.cursor, body.cursor + 2),
        })
      );
    },
  });
  return {
    calls,
    applied,
    uploads,
    step: (signal = AbortSignal.timeout(3000)) => relay.step(false, signal),
  };
}

test("overlap one read with a commit without handing uncommitted state to the next step", async () => {
  const f = fixture({
    onApply(next, calls) {
      if (next === 1)
        assert.deepEqual(
          calls.map((c) => c.cursor),
          [0, 2],
        );
    },
  });
  assert.equal((await f.step()).cursor, 2);
  assert.deepEqual(f.applied, [1, 2]);
  assert.equal(f.calls.length, 2);
  assert.equal((await f.step()).cursor, 4);
  assert.equal((await f.step()).cursor, 6);
  assert.deepEqual(
    f.calls.map((c) => c.cursor),
    [0, 2, 4],
  );
  assert(f.calls.every((c) => !c.wait && !c.packets.length));
});

test("a failed apply cancels the future read and resumes at the durable prefix", async () => {
  for (const failAt of [1, 2]) {
    const f = fixture({ failAt });
    if (failAt === 1) await assert.rejects(f.step(), /disk full/);
    else assert.equal((await f.step()).cursor, 1);
    assert.equal(f.calls[1].signal.aborted, true);
    while ((await f.step()).more) {}
    assert.equal(f.calls[2].cursor, failAt - 1);
    assert.deepEqual(f.applied.filter(Number.isInteger), [1, 2, 3, 4, 5, 6]);
  }
});

test("a new local upload supersedes a buffered read and is only sent by a real step", async () => {
  const f = fixture();
  await f.step();
  assert.equal(f.calls.length, 2);
  const local = { id: "a".repeat(24), body: "cd".repeat(32) };
  f.uploads.push(local);
  await f.step();
  assert.equal(f.calls[1].signal.aborted, true);
  assert.deepEqual(f.calls[2].packets, [local]);
  assert.equal(f.calls[2].cursor, 2);
  assert.deepEqual(f.calls[3].packets, []);
});

test("a refused read cannot erase earlier progress or publish a future revision", async () => {
  const f = fixture({
    response: (_, n) => (n === 2 ? new Response(null, { status: 401 }) : undefined),
  });
  const receipt = await f.step();
  assert.equal(receipt.cursor, 2);
  assert.equal(receipt.changed, true);
  assert.equal(f.calls.length, 2);
  const denied = await f.step();
  assert(denied.accessDenied);
  assert.equal(denied.cursor, 2);
  assert.deepEqual(f.applied, [1, 2]);
  assert.equal(f.calls.length, 2);
});

test("an abandoned page cannot apply after cancellation", async () => {
  const first = new AbortController();
  const f = fixture();
  await f.step(first.signal);
  first.abort();
  assert.equal(f.calls[1].signal.aborted, true);
  await f.step();
  assert.deepEqual(
    f.calls.map((c) => c.cursor),
    [0, 2, 2, 4],
  );
  assert.deepEqual(f.applied, [1, 2, 3, 4]);
});

test("a grade saved during download gets the next exchange without an extra read", async () => {
  const local = { id: "c".repeat(24), body: "ee".repeat(32) };
  const f = fixture({
    response(_, n) {
      if (n === 1) f.uploads.push(local);
    },
  });
  assert.equal((await f.step()).pending, 1);
  assert.equal(f.calls.length, 1);
  await f.step();
  assert.deepEqual(f.calls[1].packets, [local]);
  assert.equal(f.calls[1].cursor, 2);
});

test("a malformed buffered page leaves the first receipt valid and retries in order", async () => {
  const f = fixture({
    response: (_, n) => (n === 2 ? Response.json({ delta: 1, head: 6, changes: [] }) : undefined),
  });
  assert.equal((await f.step()).cursor, 2);
  await assert.rejects(f.step(), /Invalid sync page/);
  assert.deepEqual(f.applied, [1, 2]);
  assert.equal((await f.step()).cursor, 4);
  assert.deepEqual(
    f.calls.map((c) => c.cursor),
    [0, 2, 2, 4],
  );
});

test("cancelling the consuming step interrupts an in-flight read", async () => {
  const f = fixture({
    response: (_, n) => {
      if (n !== 2) return;
      return new Promise((_, reject) => {
        const signal = f.calls[1].signal;
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    },
  });
  await f.step();
  const controller = new AbortController();
  const consuming = f.step(controller.signal);
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(consuming, { name: "AbortError" });
  assert.deepEqual(f.applied, [1, 2]);
  assert.equal((await f.step()).cursor, 4);
});
