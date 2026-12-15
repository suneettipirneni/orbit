import assert from "node:assert/strict";
import test from "node:test";
import { createBlobSync } from "../src/index.ts";

const url = "https://example.test/v1/changes";
const token = "a".repeat(64);
const packet = { id: "1".repeat(24), body: "f".repeat(32) };
const status = () => ({ cursor: 0, pending: 0, conflicts: 0 });

test("one journal shares recovery and upload work without leaking local file names", async () => {
  let recover = true;
  let published = false;
  let uploads = 0;
  const blobs = createBlobSync({
    url,
    token,
    store: {
      plan() {
        if (recover) {
          recover = false;
          return { installed: ["private.png"] };
        }
        return { cursor: 0, packets: [packet] };
      },
      status: () => ({ ...status(), cursor: Number(published) }),
      apply(cursor, incoming) {
        assert.equal(cursor, 1);
        assert.deepEqual(incoming, packet);
        published = true;
        return { changed: ["thumbnail"] };
      },
    },
    fetch: async (endpoint, { body, signal }) => {
      uploads++;
      assert.equal(endpoint, "https://example.test/v1/media");
      assert.equal(JSON.parse(body).wait, false);
      assert(!body.includes("private.png"));
      blobs.wake();
      assert(!signal.aborted, "a file event cannot cancel an upload");
      return Response.json({ head: 1, changes: [{ ...packet, cursor: 1 }] });
    },
  });
  const first = blobs.step(true);
  assert.equal(blobs.step(false), first);
  assert.deepEqual(await first, {
    ...status(),
    changed: true,
    interrupted: true,
    more: true,
    keys: ["media", "private.png"],
  });
  assert.equal(uploads, 0);
  const uploaded = await blobs.step(true);
  assert.equal(uploads, 1);
  assert.equal(uploaded.cursor, 1);
  assert.deepEqual(uploaded.keys, ["media", "thumbnail"]);
  assert.equal((await blobs.local()).cursor, 1);
});

test("an idle poll wakes on local saves, pause and session cancellation", async () => {
  let waiting;
  let scanning = true;
  const blobs = createBlobSync({
    url,
    token,
    store: {
      status,
      plan: () => ({ cursor: 0, packets: [], scanning }),
      apply: () => assert.fail(),
    },
    fetch: async (_, { body, signal }) => {
      assert.equal(JSON.parse(body).wait, !scanning);
      if (scanning) return Response.json({ head: 0, changes: [] });
      waiting.resolve();
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      );
    },
  });
  assert.equal((await blobs.step(true)).more, true);
  scanning = false;
  const owner = new AbortController();
  for (const interrupt of [blobs.wake, blobs.interrupt, () => owner.abort(), blobs.close]) {
    waiting = Promise.withResolvers();
    const poll = blobs.step(true, interrupt === blobs.close ? undefined : owner.signal);
    await waiting.promise;
    interrupt();
    if (interrupt === blobs.close) await assert.rejects(poll, /abort/i);
    else
      assert.deepEqual(await poll, { ...status(), changed: false, interrupted: true, more: true });
  }
  assert.throws(() => blobs.step(false), /closed/);
});

test("a failed local plan reaches the scheduler and does not poison the next attempt", async () => {
  let attempts = 0;
  const blobs = createBlobSync({
    url,
    token,
    store: {
      status,
      plan() {
        if (!attempts++) throw Error("disk unavailable");
        return { cursor: 0, packets: [], seed: "1".repeat(64) };
      },
      seedChunk: () => ({ changed: ["resume"] }),
      seedFailed: () => assert.fail(),
      preview: () => assert.fail(),
      apply: () => assert.fail(),
    },
    fetch: async (_, { body }) => {
      assert.equal(JSON.parse(body).wait, false);
      return new Response(new Uint8Array(32), {
        headers: { "orbit-seed": "1".repeat(64), "content-length": "32" },
      });
    },
  });
  await assert.rejects(blobs.step(false), /disk unavailable/);
  assert.deepEqual((await blobs.step(true)).keys, ["media", "resume"]);
});

test("closing during a disk scan prevents the upload from starting", async () => {
  const scan = Promise.withResolvers();
  let sent = false;
  const blobs = createBlobSync({
    url,
    token,
    store: { status, plan: () => scan.promise, apply: () => assert.fail() },
    fetch: async () => {
      sent = true;
      throw Error("unexpected upload");
    },
  });
  const step = blobs.step(false);
  blobs.close();
  scan.resolve({ cursor: 0, packets: [packet] });
  await assert.rejects(step, /abort/i);
  assert.equal(sent, false);
});
