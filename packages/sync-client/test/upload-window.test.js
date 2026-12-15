import assert from "node:assert/strict";
import test from "node:test";
import { createRelayAdapter } from "../src/index.ts";

const first = { id: "1".repeat(24), body: "ab".repeat(16) };
const second = { id: "2".repeat(24), body: "cd".repeat(16) };

function returningReader({ readAhead = true, denied = false } = {}) {
  const calls = [];
  const queue = [first];
  const applied = [];
  let cursor = 0;
  const rows = [3, 4, 5].map((n) => ({ id: String(n).repeat(24), body: "ff".repeat(16) }));
  const client = createRelayAdapter({
    url: "https://example.test/v1/changes",
    token: "a".repeat(64),
    readAhead,
    store: {
      status: () => ({ cursor, pending: queue.length, conflicts: 0 }),
      pending: () => ({ cursor, packets: queue.slice() }),
      pendingAfter(id, limit) {
        assert.equal(limit, 256);
        const position = queue.findIndex((row) => row.id === id);
        assert(position >= 0);
        return { cursor, packets: queue.slice(position + 1) };
      },
      apply(next, packet) {
        assert.equal(next, cursor + 1);
        if (queue[0]?.id === packet.id) queue.shift();
        applied.push(packet);
        cursor = next;
        return { changed: ["notes"] };
      },
    },
    fetch: async (_, request) => {
      const { cursor, packets } = JSON.parse(request.body);
      calls.push([cursor, packets.map((p) => p.id)]);
      if (denied && packets.some((p) => p.id === second.id))
        return new Response(null, { status: 401 });
      rows.push(...packets);
      const row = rows[cursor];
      const verdict = row.id === second.id ? "conflict" : "accepted";
      return Response.json({
        head: rows.length,
        delta: 1,
        changes: [{ ...row, cursor: cursor + 1, verdict }],
      });
    },
  });
  return { calls, queue, applied, step: () => client.step(false, AbortSignal.timeout(2000)) };
}

for (const readAhead of [false, true]) {
  test(`follow stored writes in order with read-ahead ${readAhead}`, async () => {
    const f = returningReader({ readAhead });
    await f.step();
    f.queue.push(second);
    const page = await f.step();
    assert.equal(page.cursor, 2);
    assert.equal(page.pending, 2);
    assert.deepEqual(
      f.calls.filter(([, ids]) => ids.length),
      [
        [0, [first.id]],
        [readAhead ? 4 : 1, [second.id]],
      ],
    );
    assert.deepEqual(
      f.applied.map((p) => p.verdict),
      ["accepted", "accepted"],
    );
    for (let i = 0; i < 3; i++) await f.step();
    assert.deepEqual(f.queue, []);
    assert.deepEqual(f.applied.slice(3), [
      { ...first, verdict: "accepted" },
      { ...second, verdict: "conflict" },
    ]);
    assert.equal(f.calls.filter(([, ids]) => ids.length).length, 2);
  });
}

test("access denial on a later upload preserves the old cursor and both pending edits", async () => {
  const f = returningReader({ denied: true });
  await f.step();
  f.queue.push(second);
  const page = await f.step();
  assert.equal(page.accessDenied, true);
  assert.equal(page.cursor, 1);
  assert.equal(f.applied.length, 1);
  assert.deepEqual(f.queue, [first, second]);
});

test("a concurrent upload can extend the tip but cannot move a reader's checkpoint", async () => {
  const { combineUpload } = await import("../src/relay/upload-window.ts");
  const prefix = {
    page: { cursor: 0 },
    head: 7,
    changes: [first],
    checkpoints: { end: "saved", head: "old" },
  };
  const receipt = {
    page: { cursor: 4 },
    head: 9,
    changes: [second],
    checkpoints: { end: "elsewhere", head: "new" },
  };
  for (const [read, upload] of [
    [prefix, receipt],
    [receipt, prefix],
  ]) {
    const result = await combineUpload(Promise.resolve(read), Promise.resolve(upload), {
      cursor: 0,
      packets: [second],
    });
    assert.deepEqual(result.checkpoints, { end: read.checkpoints.end, head: "new" });
    assert.equal(result.head, 9);
    assert.equal(result.changes, read.changes);
  }
});

test("a longer upload can disagree with the pull at an intermediate position", async () => {
  const { combineUpload } = await import("../src/relay/upload-window.ts");
  const pull = {
    page: { cursor: 1 },
    head: 5,
    changes: [first],
    checkpoints: { end: "two", head: "five" },
    encoded: true,
  };
  const push = {
    page: { cursor: 4 },
    head: 6,
    changes: [second],
    checkpoints: { end: "other five", head: "six" },
    encoded: false,
  };
  const join = () => combineUpload(Promise.resolve(pull), Promise.resolve(push), pull.page);
  await assert.rejects(join(), (error) => error.reason.historyMismatch);
  push.checkpoints.end = "five";
  const result = await join();
  assert.equal(result.encoded, false);
  assert.deepEqual(result.checkpoints, { end: "two", head: "six" });
});
