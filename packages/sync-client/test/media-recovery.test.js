import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  createRelayAdapter,
  createSyncClient,
  describeInitialMedia,
  describeMediaRecovery,
  InvalidSyncPacket,
  mediaView,
} from "../src/index.ts";

const packets = ["1", "2", "3"].map((n, i) => ({
  id: n.repeat(24),
  body: n.repeat(32),
  cursor: i + 1,
}));
function receiver(apply, status, requests) {
  return createRelayAdapter({
    channel: "media",
    url: "https://example.test/v1/changes",
    token: "a".repeat(64),
    store: {
      pending: () => ({ cursor: status().cursor, packets: [] }),
      status,
      apply,
    },
    fetch: async (_, request) => {
      const { cursor } = JSON.parse(request.body);
      requests.push(cursor);
      return Response.json({ head: 3, changes: packets.slice(cursor) });
    },
  });
}

test(
  "a visible picture refreshes once before the audio pause and stays warm after repair",
  { timeout: 4000 },
  async (t) => {
    let cursor = 0;
    let repaired = false;
    const requests = [];
    const writes = [];
    const status = () => ({ cursor, pending: 0, conflicts: 0, seedRemaining: repaired ? 0 : 5 });
    const media = receiver(
      (next) => {
        writes.push(next);
        if (!repaired && next === 2) throw new InvalidSyncPacket("media");
        cursor = next;
        return { changed: ["media:" + ["moon.png", "voice.mp3", "sun.png"][next - 1]] };
      },
      status,
      requests,
    );

    const client = createSyncClient();
    t.after(() => client.dispose());
    const picture = mediaView(client.media, new Set(["media:moon.png"]));
    const notifications = [];
    t.after(picture.subscribe(() => notifications.push(picture.getSnapshot())));
    client.connect({ step: async () => null, media });
    while (!client.media.getSnapshot().invalidPacket) await delay(2);
    const paused = client.media.getSnapshot();
    assert.equal(paused.cursor, 1);
    assert.equal(paused.invalidPacket, 2);
    assert.equal(paused.lastSync, 0);
    assert.match(describeMediaRecovery(paused), /verify attachment change 2/);
    assert.equal(describeInitialMedia(paused), "");
    assert.deepEqual(notifications, [1]);
    client.setActive(false);
    client.setActive(true);
    await delay(35);
    assert.deepEqual(requests, [0]);

    repaired = true;
    client.syncNow();
    while (!client.media.getSnapshot().lastSync) await delay(2);
    assert.equal(requests[1], 1);
    assert.deepEqual(writes, [1, 2, 2, 3]);
    assert.deepEqual(notifications, [1]);
    assert.equal(describeMediaRecovery(client.media.getSnapshot()), "");
  },
);

test("a local attachment write failure can retry without a relay repair warning", async () => {
  const localError = new Error("cannot write local file");
  const media = receiver(
    () => {
      throw localError;
    },
    () => ({ cursor: 0, pending: 0, conflicts: 0 }),
    [],
  );
  await assert.rejects(
    media.step(false, AbortSignal.timeout(1000)),
    (error) => error === localError,
  );
});

test("initial download counts distinguish temporary outages from required updates", () => {
  assert.equal(
    describeInitialMedia({ seedRemaining: 1, offline: false }),
    "One attachment left to download",
  );
  assert.equal(
    describeInitialMedia({ seedRemaining: 2, offline: true }),
    "Download paused · 2 attachments left to download",
  );
  assert.equal(describeInitialMedia({ seedRemaining: 0, offline: false }), "");
  assert.equal(
    describeInitialMedia({ seedRemaining: 1, offline: true, updateRequired: "app" }),
    "",
  );
  assert.equal(
    describeMediaRecovery({ updateRequired: "app" }),
    "Update Orbit to resume attachment sync.",
  );
  assert.equal(
    describeMediaRecovery({ updateRequired: "server" }),
    "Update the Orbit Sync server to resume attachment sync.",
  );
});

test("a malformed seed identifier never leaves the device and a truncated object is never installed", async () => {
  const { fetchSeedObject } = await import("../src/relay/seed.ts");
  const send = async () => assert.fail("unexpected download");
  const read = (id, response) =>
    fetchSeedObject(
      send,
      new URL("https://example.test"),
      "token",
      id,
      AbortSignal.timeout(1000),
      response,
    );
  await assert.rejects(read("invalid"), /Invalid initial attachment identifier/);
  await assert.rejects(
    read("a".repeat(64), new Response(new Uint8Array(29), { headers: { "content-length": "30" } })),
    /Incomplete initial attachment/,
  );
});

test("an interrupted install requests another step even when all bytes are journaled", async () => {
  let cursor = 0;
  const media = receiver(
    (next) => {
      // The journal saves a durable install request before the filesystem
      // rename. The last receipt can exist while the file is still private.
      cursor = next;
      if (next === 3) throw Error("cannot install recording");
      return { changed: ["media:picture.png"] };
    },
    () => ({ cursor, pending: 0, conflicts: 0 }),
    [],
  );
  const page = await media.step(false, AbortSignal.timeout(1000));
  assert.equal(page.cursor, 3);
  assert.deepEqual(page.keys, ["media", "media:picture.png"]);
  assert.equal(page.more, true);
});
