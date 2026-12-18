import test from "node:test";
import assert from "node:assert/strict";
import { createRelayAdapter } from "@orbit/sync-client";

// A preview delivers bytes ahead of the ordered log. Even when that
// shortcut fails, the cursor reflects only the rows actually committed.
for (const fails of [false, true]) {
  test(
    "ordered attachment progress survives a " + (fails ? "failed" : "successful") + " preview",
    async () => {
      const row = { cursor: 1, id: "a".repeat(24), body: "b".repeat(32) };
      const later = { cursor: 3, id: "c".repeat(24), body: "d".repeat(32) };
      const requests = [];
      let cursor = 0;
      const adapter = createRelayAdapter({
        url: "https://example.test/v1/changes",
        token: "e".repeat(64),
        channel: "media",
        store: {
          pending: () => ({
            cursor,
            checkpoint: "0".repeat(64),
            packets: [],
            want: "f".repeat(32),
          }),
          status: () => ({ cursor, pending: 0, conflicts: 0 }),
          apply(position) {
            cursor = position;
            return { changed: ["ordered"] };
          },
          preview(head, entries, checkpoint) {
            requests.push({ head, entries, cursor, checkpoint });
            if (fails) throw Error("obsolete");
            return { changed: ["visible"] };
          },
        },
        fetch: async () =>
          Response.json({
            head: 3,
            changes: [row],
            checkpoints: { end: "1".repeat(64), head: "3".repeat(64) },
            preview: [later],
          }),
      });
      const result = await adapter.step(false, AbortSignal.timeout(2000));
      assert.deepEqual(requests, [
        { head: 3, entries: [later], cursor: 1, checkpoint: "3".repeat(64) },
      ]);
      assert.equal(result.cursor, 1);
      assert.deepEqual(result.keys, fails ? ["media", "ordered"] : ["media", "ordered", "visible"]);
    },
  );
}

test("a local write failure publishes only saved files and defers previews until retry", async () => {
  const rows = [1, 2, 3].map((cursor) => ({
    cursor,
    id: String(cursor).repeat(24),
    body: "b".repeat(32),
  }));
  const diskFull = Error("disk full");
  const previews = [];
  let cursor = 0;
  let blocked = true;
  const adapter = createRelayAdapter({
    url: "https://example.test/v1/changes",
    token: "e".repeat(64),
    channel: "media",
    store: {
      pending: () => ({ cursor, packets: [], checkpoint: "0".repeat(64), want: "f".repeat(32) }),
      status: () => ({ cursor, pending: 0, conflicts: 0 }),
      apply(position) {
        if (blocked && position === 2) throw diskFull;
        cursor = position;
        return { changed: ["media:" + cursor] };
      },
      preview() {
        previews.push(cursor);
        return { changed: ["media:3"] };
      },
    },
    fetch: async () =>
      Response.json({
        head: 3,
        changes: rows.slice(cursor, 2),
        checkpoints: { end: "2".repeat(64), head: "3".repeat(64) },
        preview: [rows[2]],
      }),
  });
  const step = () => adapter.step(false, AbortSignal.timeout(2000));
  const first = await step();
  assert.equal(first.cursor, 1);
  assert.equal(first.more, true);
  assert.deepEqual(first.keys, ["media", "media:1"]);
  assert.deepEqual(previews, []);
  await assert.rejects(step(), diskFull);
  blocked = false;
  const resumed = await step();
  assert.deepEqual(resumed.keys, ["media", "media:2", "media:3"]);
  assert.deepEqual(previews, [2]);
});
