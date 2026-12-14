import test from "node:test";
import assert from "node:assert/strict";
import { createRelayAdapter } from "../src/index.js";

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
      assert.deepEqual(JSON.parse(request.body), { cursor: 0, packets: [packet], wait: false });
      assert.equal(request.redirect, "error");
      return Response.json({
        head: 3,
        changes: [
          { cursor: 1, ...packet },
          { cursor: 3, ...packet },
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
    fetch: async () => Response.json({ head: 3, changes: [{ cursor: 2, ...packet }] }),
  });
  const page = await adapter.step(false, new AbortController().signal);
  assert.deepEqual(page.keys, ["collection", "notes"]);
  assert.equal(page.more, true);
});
