import test from "node:test";
import assert from "node:assert/strict";
import { applyDeltas, InvalidSyncPacket } from "../src/relay/delta.ts";
import { createRelayAdapter } from "../src/index.ts";

const url = "https://example.test/v1/changes";
const token = "c".repeat(64);
const packet = { id: "a".repeat(24), body: "b".repeat(32) };
const echo = { cursor: 1, id: packet.id, verdict: "accepted", echo: true };

test("a committed echo reuses only its own sealed bytes and keeps the server verdict", async () => {
  const limits = [];
  const adapter = createRelayAdapter({
    url,
    token,
    store: {
      pending(limit) {
        limits.push(limit);
        return { cursor: 0, packets: [packet] };
      },
    },
    async fetch(_, request) {
      assert.equal(request.headers["Orbit-Delta"], "1");
      if (limits.length === 2) return new Response(null, { status: 400 });
      if (limits.length === 3)
        return Response.json({ head: 1, changes: [{ cursor: 1, ...packet, verdict: "accepted" }] });
      return Response.json({ delta: 1, head: 1, changes: [{ ...echo, verdict: "conflict" }] });
    },
  });
  const next = () => adapter.exchange(AbortSignal.timeout(2000));
  assert.deepEqual((await next()).changes, [{ cursor: 1, ...packet, verdict: "conflict" }]);
  await assert.rejects(next(), /400/);
  await next();
  await next();
  assert.deepEqual(limits, [64, 256, 64, 64]);
});

test("unknown, duplicate and ambiguous echoes fail before applying any part of a page", async () => {
  const first = { cursor: 1, id: "f".repeat(24), body: packet.body, verdict: "accepted" };
  const second = { ...echo, cursor: 2 };
  for (const [delta, entry] of [
    [undefined, second],
    [1, { ...second, id: "0".repeat(24) }],
    [1, { ...second, body: packet.body }],
    [1, { ...first, cursor: 2 }],
    [2, second],
  ]) {
    let applied = false;
    const adapter = createRelayAdapter({
      url,
      token,
      store: {
        pending: () => ({ cursor: 0, packets: [packet] }),
        apply() {
          applied = true;
          return { changed: [] };
        },
      },
      fetch: async () => Response.json({ delta, head: 2, changes: [first, entry] }),
    });
    await assert.rejects(adapter.step(false, AbortSignal.timeout(1000)), /sync/);
    assert.equal(applied, false);
  }
});

test("short commits and fragments resume from the first unapplied cursor", async () => {
  const rows = Array.from({ length: 40 }, (_, i) => ({
    id: (i + 1).toString(16).padStart(24, "0"),
    body: "a".repeat(i === 21 ? 4500 : 64),
    cursor: i + 1,
    verdict: "accepted",
  }));
  const visited = [],
    single = [];
  let cursor = 0;
  const adapter = createRelayAdapter({
    url,
    token,
    store: {
      pending: () => ({ cursor, packets: [] }),
      status: () => ({ cursor, pending: 0, conflicts: 0 }),
      apply(next) {
        single.push(next);
        visited.push(next);
        cursor = next;
        return { changed: ["notes"] };
      },
      applyGroup(entries) {
        assert(entries.length <= 16);
        assert(entries.every((entry) => entry.body.length <= 4096));
        // The first entry could be a short authenticated final fragment.
        if (entries[0].cursor === 1) return { applied: 0, changed: [] };
        const prefix = entries.slice(0, 5);
        for (const entry of prefix) visited.push(entry.cursor);
        cursor = prefix.at(-1).cursor;
        return { applied: prefix.length, changed: ["cards"] };
      },
    },
    fetch: async () => Response.json({ delta: 1, head: rows.length, changes: rows }),
  });
  const page = await adapter.step(false, AbortSignal.timeout(2000));
  assert.equal(page.cursor, rows.length);
  assert.deepEqual(
    visited,
    rows.map((row) => row.cursor),
  );
  assert(single.includes(1) && single.includes(22));
  assert.deepEqual(page.keys, ["collection", "notes", "cards"]);
});

test("legacy entries survive a modern reader catching up from an older log", async () => {
  const row = { ...packet, cursor: 1, verdict: "legacy" };
  const adapter = createRelayAdapter({
    url,
    token,
    store: { pending: () => ({ cursor: 0, packets: [] }) },
    fetch: async () => Response.json({ head: 1, changes: [row] }),
  });
  assert.deepEqual((await adapter.exchange(AbortSignal.timeout(2000))).changes, [row]);
});

const replayRows = [1, 2, 3].map((cursor) => ({
  ...packet,
  cursor,
  id: String(cursor).repeat(24),
  verdict: "accepted",
}));

test("an impossible batch receipt cannot authorize a fallback or skip a change", async () => {
  for (const applied of [-1, 0.5, replayRows.length + 1]) {
    const adapter = createRelayAdapter({
      url,
      token,
      store: {
        pending: () => ({ cursor: 0, packets: [] }),
        applyGroup: () => ({ applied, changed: [] }),
        apply: () => assert.fail("invalid receipt must stop replay"),
      },
      fetch: async () => Response.json({ head: replayRows.length, changes: replayRows }),
    });
    await assert.rejects(adapter.step(false, AbortSignal.timeout(2000)), /Invalid applied prefix/);
  }
});

for (const saved of [0, 1]) {
  test(`pause during a group fallback resumes after exactly ${saved} saved edits`, async () => {
    const pause = new AbortController();
    const requests = [];
    const applied = [];
    let cursor = 0;
    const adapter = createRelayAdapter({
      url,
      token,
      store: {
        pending: () => ({ cursor, packets: [] }),
        status: () => ({ cursor, pending: 0, conflicts: 0 }),
        applyGroup(entries) {
          if (!cursor && saved) {
            cursor = entries[0].cursor;
            applied.push(cursor);
            return { applied: 1, changed: ["decks"] };
          }
          // Native replay yields to the UI after a transaction. The user
          // pauses before the owner can retry this entry on its own.
          if (!pause.signal.aborted) queueMicrotask(() => pause.abort());
          return { applied: 0, changed: [] };
        },
        apply(next) {
          applied.push(next);
          cursor = next;
          return { changed: ["cards"] };
        },
      },
      fetch: async (_, request) => {
        const { cursor } = JSON.parse(request.body);
        requests.push(cursor);
        return Response.json({ head: replayRows.length, changes: replayRows.slice(cursor) });
      },
    });
    const first = adapter.step(false, pause.signal);
    if (saved) {
      const page = await first;
      assert.equal(page.cursor, 1);
      assert.deepEqual(page.keys, ["collection", "decks"]);
      assert.equal(page.more, true);
    } else {
      await assert.rejects(first, { name: "AbortError" });
    }
    assert.deepEqual(applied, saved ? [1] : []);
    const resumed = await adapter.step(false, AbortSignal.timeout(2000));
    assert.deepEqual(requests, [0, saved]);
    assert.deepEqual(applied, [1, 2, 3]);
    assert.equal(resumed.more, false);
  });
}

test("single-entry replay stops at a pause and distinguishes a corrupt suffix", async () => {
  const controller = new AbortController();
  const writes = [];
  const store = {
    apply(cursor) {
      writes.push(cursor);
      if (cursor === 2) throw new InvalidSyncPacket();
      controller.abort();
      return { changed: ["cards"] };
    },
  };
  const partial = await applyDeltas(store, replayRows, true, controller.signal);
  assert.deepEqual(writes, [1]);
  assert.equal(partial.complete, false);
  assert.equal(partial.invalidPacket, undefined);
  assert.deepEqual([...partial.keys], ["cards"]);
  // A cancelled resume must stop before even the first write. The same
  // suffix on a fresh signal can then report its exact failing position.
  const suffix = replayRows.slice(1);
  await assert.rejects(applyDeltas(store, suffix, true, controller.signal), { name: "AbortError" });
  assert.deepEqual(writes, [1]);
  const failed = await applyDeltas(store, suffix, true, new AbortController().signal);
  assert.equal(failed.invalidPacket, 2);
  assert.equal(failed.complete, false);
  assert.deepEqual(writes, [1, 2]);
});
