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
