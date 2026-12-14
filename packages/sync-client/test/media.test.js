import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "../src/index.ts";

const page = { cursor: 1, pending: 0, conflicts: 0, more: false, changed: false };
function hold(signal) {
  return new Promise((_, reject) =>
    signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
  );
}

test(
  "a stalled attachment never blocks a local change or the collection loop",
  { timeout: 3000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const transfer = Promise.withResolvers();
    const pushed = Promise.withResolvers();
    let edited = false;
    const disconnect = client.connect({
      async step(wait, signal) {
        if (edited) pushed.resolve();
        return wait ? hold(signal) : page;
      },
      media: {
        async step(_, signal) {
          transfer.resolve(signal);
          return hold(signal);
        },
      },
    });
    const signal = await transfer.promise;
    assert.equal(await client.mutate(async () => (edited = true)), true);
    await pushed.promise;
    assert(!signal.aborted);
    disconnect();
    assert(signal.aborted);
  },
);

test(
  "only completed transfers invalidate media, leaving deck reads and sync subscribers alone",
  { timeout: 3000 },
  async (t) => {
    const client = createSyncClient();
    t.after(() => client.dispose());
    const counts = { media: 0, decks: 0 };
    for (const key of Object.keys(counts)) {
      const handle = client.preload({ key, dependencies: [key], load: () => ++counts[key] });
      handle.subscribe(() => {});
      await handle.ready;
    }
    let collectionTicks = 0;
    client.subscribe(() => collectionTicks++);
    const installed = Promise.withResolvers();
    const revisions = [];
    client.media.subscribe(() => revisions.push(client.media.getSnapshot().revision));
    let chunk = 0;
    client.connect({
      step: (_, signal) => hold(signal),
      media: {
        async step(_, signal) {
          if (++chunk === 1) return { ...page, receiving: 1, more: true };
          if (chunk === 2) {
            assert.deepEqual(counts, { media: 1, decks: 1 });
            return { ...page, cursor: 2, receiving: 0, changed: true };
          }
          return hold(signal);
        },
        changed: installed.resolve,
      },
    });
    await installed.promise;
    assert.deepEqual(revisions, [0, 2]);
    assert.deepEqual(counts, { media: 2, decks: 1 });
    assert.equal(collectionTicks, 0);
  },
);

test("a face observes only its installed attachments and keeps the receipt across unrelated ticks", async () => {
  const { mediaView } = await import("../src/index.ts");
  const { store } = await import("../src/store.ts");
  const status = store({ revision: 1 });
  const source = mediaView(
    status,
    '<img src="Mercury%20&amp;%20Venus.png">[sound:sun.mp3] other.png',
  );
  const updates = [];
  const unsubscribe = source.subscribe(() => updates.push(source.getSnapshot()));
  status.publish({ revision: 2, keys: ["media", "media:other.png"] });
  status.publish({ revision: 3, keys: ["media", "media:Mercury & Venus.png"] });
  status.publish({ revision: 4, keys: ["media", "media:mars.mp3"] });
  status.publish({ revision: 4, receiving: 2 });
  assert.equal(source.getSnapshot(), 3);
  status.publish({ revision: 5, keys: ["media:sun.mp3"] });
  unsubscribe();
  assert.deepEqual(updates, [3, 5]);
  assert.equal(status.observed, false);
});

test("media hints stay out of the body and an older server can ignore them", async () => {
  const { createRelayAdapter } = await import("../src/index.ts");
  const index = "b".repeat(56) + "1",
    want = "c".repeat(32);
  const packet = { id: "a".repeat(24), body: "d".repeat(32) };
  let cursor = 0;
  const adapter = createRelayAdapter({
    url: "http://127.0.0.1:4181/v1/changes",
    token: "e".repeat(64),
    channel: "media",
    store: {
      pending: () => ({
        cursor,
        packets: [{ ...packet, name: "private.png" }],
        review: ["secret"],
        index,
        want,
      }),
      preview: () => assert.fail("legacy response"),
      apply: (position) => {
        cursor = position;
        return { changed: ["media:private.png"] };
      },
      status: () => ({ cursor, pending: 0, conflicts: 0 }),
    },
    fetch: async (_, options) => {
      assert.equal(options.headers["Orbit-Media-Index"], index);
      assert.equal(options.headers["Orbit-Media-Want"], want);
      assert.deepEqual(JSON.parse(options.body), { cursor: 0, packets: [packet], wait: false });
      return Response.json({ head: 1, changes: [{ ...packet, cursor: 1 }] });
    },
  });
  const page = await adapter.step(false, AbortSignal.timeout(1000));
  assert.deepEqual(page.keys, ["media", "media:private.png"]);
  assert.equal(page.cursor, 1);
});

test(
  "initial files at cursor zero refresh only the faces that use them",
  { timeout: 3000 },
  async (t) => {
    const { mediaView } = await import("../src/index.ts");
    const client = createSyncClient();
    t.after(() => client.dispose());
    const view = mediaView(client.media, '<img src="moon.png">[sound:sun.mp3]');
    const revisions = [];
    const done = Promise.withResolvers();
    const stop = view.subscribe(() => revisions.push(view.getSnapshot()));
    t.after(stop);
    const names = ["moon.png", "other.png", "sun.mp3"];
    client.connect({
      step: (_, signal) => hold(signal),
      media: {
        async step(_, signal) {
          const name = names.shift();
          if (!name) {
            done.resolve();
            return hold(signal);
          }
          return {
            ...page,
            cursor: 0,
            more: true,
            changed: true,
            seedRemaining: names.length,
            keys: ["media", "media:" + name],
          };
        },
      },
    });
    await done.promise;
    assert.equal(client.media.getSnapshot().cursor, 0);
    assert.deepEqual(revisions, [1, 3]);
  },
);

test("the server can fill an empty poll with the requested object and older servers can use a separate download", async () => {
  const { createRelayAdapter } = await import("../src/index.ts");
  const id = "2".repeat(64),
    token = "3".repeat(64);
  for (const inline of [true, false]) {
    let requests = 0,
      installed = false;
    const client = createRelayAdapter({
      channel: "media",
      url: "https://example.test/v1/changes",
      token,
      store: {
        pending: () => ({ cursor: 3, packets: [], seed: id }),
        status: () => ({ cursor: 3, conflicts: 0, pending: 0 }),
        seedChunk: (received, bytes) => {
          assert.equal(received, id);
          assert.equal(bytes.length, 42);
          installed = true;
          return { changed: ["media:private.png"] };
        },
      },
      fetch: async (url, options) => {
        requests++;
        assert.equal(options.redirect, "error");
        assert.equal(options.headers.Authorization, "Bearer " + token);
        if (requests === 1) {
          assert.equal(url, "https://example.test/v1/media");
          assert.equal(options.headers["Orbit-Seed"], id);
          assert.deepEqual(JSON.parse(options.body), { cursor: 3, packets: [], wait: false });
          if (!inline) return Response.json({ head: 3, changes: [] });
        } else {
          assert.equal(url, "https://example.test/v1/objects/" + id);
        }
        return new Response(new Uint8Array(42), {
          headers: { "Content-Length": "42", ...(inline ? { "Orbit-Seed": id } : {}) },
        });
      },
    });
    const result = await client.step(true, AbortSignal.timeout(1000));
    assert.equal(requests, inline ? 1 : 2);
    assert(installed);
    assert.equal(result.cursor, 3);
    assert.deepEqual(result.keys, ["media", "media:private.png"]);
    assert.equal(result.more, false);
  }
});

test("availability asks once per local file and keeps extracted audio filenames literal", async () => {
  const { reviewMediaNames } = await import("../src/index.ts");
  const html = [
    '<img src="sky%20%26%20moon.png#night"><img src="sky &amp; moon.png">',
    '[sound:100%20real.wav]<audio src="song.mp3?rev=1"></audio>',
    '<img src="https://example.com/picture"><img src="data:image/png;base64,AAA">',
    '<img src="..%2Fprivate"><img src="%00"><img src="..">',
  ].join("");
  assert.deepEqual(reviewMediaNames(html, ["clip.ogg", "song.mp3", "../private"]), [
    "sky & moon.png",
    "100%20real.wav",
    "song.mp3",
    "clip.ogg",
  ]);
  assert.deepEqual(reviewMediaNames("The word moon.png alone is plain text."), []);
});
