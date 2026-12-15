import test from "node:test";
import assert from "node:assert/strict";
import { createRelayAdapter } from "../src/index.ts";

const url = "https://example.test/v1/changes";
const token = "c".repeat(64);
const packet = { id: "a".repeat(24), body: "b".repeat(32) };

test("a relay never receives host-only fields and a gap rejects the entire page", async () => {
  let applied = 0;
  const adapter = createRelayAdapter({
    url,
    token,
    store: {
      pending: () => ({ cursor: 0, packets: [packet], localKey: "fixture" }),
      apply: () => {
        applied++;
        return { changed: [] };
      },
    },
    fetch: async (_, request) => {
      assert.deepEqual(JSON.parse(request.body), {
        protocol: 6,
        cursor: 0,
        packets: [packet],
        wait: false,
      });
      assert.equal(request.redirect, "error");
      return Response.json({
        head: 3,
        changes: [
          { cursor: 1, ...packet, verdict: "accepted" },
          { cursor: 3, ...packet, id: "d".repeat(24), verdict: "accepted" },
        ],
      });
    },
  });
  await assert.rejects(adapter.step(true, new AbortController().signal), /Missing/);
  assert.equal(applied, 0);
});

test("the adapter returns precise invalidations and rejects insecure remote endpoints", async () => {
  assert.throws(
    () => createRelayAdapter({ url: "http://example.test/v1/changes", token }),
    /Invalid/,
  );
  const adapter = createRelayAdapter({
    url,
    token,
    store: {
      pending: () => ({ cursor: 1, packets: [] }),
      apply: () => ({ changed: ["notes", "notes"] }),
      status: () => ({ cursor: 2, pending: 0, conflicts: 0 }),
    },
    fetch: async () =>
      Response.json({ head: 3, changes: [{ cursor: 2, ...packet, verdict: "accepted" }] }),
  });
  const page = await adapter.step(false, new AbortController().signal);
  assert.deepEqual(page.keys, ["collection", "notes"]);
  assert.equal(page.more, true);
});

test("after a committed push the client pulls deltas until the echo without resending the batch", async () => {
  let cursor = 0;
  let pending = 1;
  const transfers = [];
  const adapter = createRelayAdapter({
    url,
    token,
    store: {
      status: () => ({ cursor, pending, conflicts: 0 }),
      pending: () => ({ cursor, packets: pending ? [{ ...packet, verdict: "accepted" }] : [] }),
      apply(next, entry) {
        cursor = next;
        if (entry.id === packet.id) pending = 0;
        return { changed: [] };
      },
    },
    async fetch(_, request) {
      const body = JSON.parse(request.body);
      assert.equal(body.cursor, cursor);
      transfers.push(body.packets);
      return Response.json({
        head: 3,
        changes: [
          {
            ...packet,
            id: cursor === 2 ? packet.id : String(cursor + 1).repeat(24),
            cursor: cursor + 1,
            verdict: "accepted",
          },
        ],
      });
    },
  });
  for (let i = 0; i < 3; i++) await adapter.step(false, AbortSignal.timeout(1000));
  assert.equal(pending, 0);
  assert.deepEqual(transfers, [[packet], [], []]);
});

test("a missing decision or damaged packet rejects the entire collection page", async () => {
  // Give the second operation its own ID. A duplicate would be rejected
  // before the client ever inspects the server decision or sealed bytes.
  const second = { cursor: 2, id: "d".repeat(24), body: packet.body };
  for (const invalid of [
    second,
    { ...second, verdict: "client-decides" },
    { ...second, verdict: "accepted", body: "not-hex".repeat(6) },
  ]) {
    let applied = false;
    const adapter = createRelayAdapter({
      url,
      token,
      store: {
        pending: () => ({ cursor: 0, packets: [] }),
        apply() {
          applied = true;
          return { changed: [] };
        },
      },
      fetch: async () =>
        Response.json({
          head: 2,
          changes: [{ cursor: 1, ...packet, verdict: "accepted" }, invalid],
        }),
    });
    await assert.rejects(adapter.step(false, AbortSignal.timeout(1000)), /Missing/);
    assert(!applied);
  }
});
