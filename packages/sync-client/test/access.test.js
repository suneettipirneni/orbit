import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createSyncClient, createRelayAdapter } from "../src/index.js";

test(
  "access denial pauses both channels while local writes remain observable until explicit retry",
  { timeout: 4000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    let pending = 0,
      allowed = false;
    const attempts = { collection: 0, media: 0 };
    function adapter(channel) {
      return createRelayAdapter({
        url: "https://example.test/v1/changes",
        token: "c".repeat(64),
        channel,
        store: {
          status: () => ({ cursor: 7, pending, conflicts: 0 }),
          pending: () => ({ cursor: 7, packets: [] }),
        },
        fetch: async () => {
          attempts[channel]++;
          if (!allowed) return new Response(null, { status: 401 });
          return Response.json({ head: 7, changes: [] });
        },
      });
    }
    client.connect({ ...adapter("collection"), media: adapter("media") });
    while (!client.getSnapshot().accessDenied || !client.media.getSnapshot().accessDenied)
      await delay(2);
    client.setActive(false);
    client.setActive(true);
    await client.mutate(() => ++pending);
    while (!client.getSnapshot().pending) await delay(2);
    await delay(40);
    assert.deepEqual(attempts, { collection: 1, media: 1 });
    assert.equal(client.getSnapshot().lastSync, 0);
    assert.equal(client.getSnapshot().pending, 1);
    allowed = true;
    pending = 0;
    client.syncNow();
    while (!client.getSnapshot().lastSync || !client.media.getSnapshot().lastSync) await delay(2);
    assert(!client.getSnapshot().accessDenied);
    assert(!client.media.getSnapshot().offline);
  },
);
