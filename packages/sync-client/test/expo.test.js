import assert from "node:assert/strict";
import test from "node:test";
import { createExpoCollection, createExpoAdapter } from "@orbit/sync-client/expo";

const url = "https://example.test/v1/changes";
const digest = (n) => String(n).repeat(64);
const packet = (n) => ({ id: String(n).repeat(24), body: String(n).repeat(32) });
const begin = (cursor) => ({
  action: "beginApply",
  cursor,
  packet: packet(cursor),
  verdict: "accepted",
});
const entry = (cursor) => ({ ...packet(cursor), cursor, verdict: "accepted" });
const status = (cursor) => JSON.stringify({ cursor, pending: 2, conflicts: 0 });
const ok = (page) => ({ status: 200, headers: {}, body: JSON.stringify(page) });
const bridge = {
  orbitEndpoint: async () => url,
  orbitLocalStatus: async () => status(0),
  orbitPending: async () => JSON.stringify({ cursor: 0, packets: [] }),
};

for (const split of [false, true])
  test("Expo parallel collection histories " + (split ? "disagree" : "match"), async () => {
    let cursor = 0;
    const calls = [];
    const collection = createExpoCollection({
      ...bridge,
      orbitLocalStatus: async () => status(cursor),
      orbitPending: async (limit, after) => {
        assert.equal(limit, cursor ? 256 : 64);
        assert.equal(after, cursor ? packet(4).id : null);
        return JSON.stringify({
          cursor,
          checkpoint: digest(cursor),
          packets: [packet(cursor + 4)],
        });
      },
      async orbitRequest(id, endpoint, headers, json) {
        assert.equal(endpoint, url);
        assert.equal(headers.Authorization, undefined);
        const request = JSON.parse(json);
        const start = request.cursor;
        calls.push(start);
        const end = start + 1;
        const head = start === 0 ? 4 : 5;
        return ok({
          delta: 1,
          head,
          changes: [entry(end)],
          checkpoints: {
            end: digest(end),
            head: digest(split && start === 1 ? 9 : head),
          },
        });
      },
      async orbitApply(json) {
        assert.deepEqual(JSON.parse(json), begin(++cursor));
        return JSON.stringify({
          applied: 1,
          changed: ["library"],
          queueUnchanged: true,
          turnInvalidated: cursor === 2,
        });
      },
    });
    assert.equal(await collection.local(), status(0));
    const signal = AbortSignal.timeout(2000);
    const start = collection.step(false, signal);
    assert.equal(start, collection.step(false, signal));
    assert.equal((await start).activeChanged, false);
    const next = await collection.step(false, signal);
    assert.deepEqual(calls, split ? [0, 1, 4] : [0, 1, 4, 2]);
    assert.equal(next.historyMismatch, split ? true : undefined);
    assert.equal(next.activeChanged, !split);
    assert.equal(next.cursor, split ? 1 : 2);
    assert.equal(next.pending, 2);
  });

test("Expo publishes only the committed prefix of a failed group", async () => {
  let cursor = 0;
  const collection = createExpoCollection({
    ...bridge,
    orbitLocalStatus: async () => status(cursor),
    orbitRequest: async () => ok({ head: 3, changes: [entry(1), entry(2), entry(3)] }),
    async orbitApply(json) {
      const { action, entries: rows } = JSON.parse(json);
      if (rows?.length === 3) {
        cursor = 1;
        return JSON.stringify({ applied: 1, turnInvalidated: true, changed: ["library"] });
      }
      return JSON.stringify(
        action === "beginApply"
          ? { invalidPacket: true }
          : { applied: 0, turnInvalidated: false, changed: [] },
      );
    },
  });
  const result = await collection.step(false, AbortSignal.timeout(1000));
  assert.equal(result.cursor, 1);
  assert.equal(result.invalidPacket, 2);
  assert.deepEqual(result.keys, ["collection", "library"]);
  assert.equal(result.activeChanged, true);
});

test("Expo native wake interrupts a poll and removes listeners", async () => {
  const stop = new AbortController();
  let wake, cancelled, removed;
  const channel = createExpoCollection({
    ...bridge,
    addListener(event, listener) {
      assert.equal(event, "onCollectionWake");
      wake = listener;
      return {
        remove() {
          removed = true;
        },
      };
    },
    async orbitRequest(id, _, headers, body) {
      assert(JSON.parse(body).wait);
      wake();
      assert.equal(cancelled, id);
      throw Error("Stopped");
    },
    cancelOrbitRequest(id) {
      cancelled = id;
    },
  });
  const unsubscribe = channel.subscribe(() => stop.abort());
  await assert.rejects(channel.step(true, stop.signal), /Stopped/);
  unsubscribe();
  assert(removed);
});

test("Expo never treats a lost profile as an empty queue", async () => {
  const channel = createExpoCollection({
    ...bridge,
    orbitLocalStatus: async () => "null",
    orbitRequest: async () => ({ status: 401, headers: {}, body: "" }),
  });
  await assert.rejects(channel.step(false, AbortSignal.timeout(1000)), /profile/);
});

test("a missing relay token requires an authenticated transport", async () => {
  const { createRelayAdapter } = await import("@orbit/sync-client");
  assert.throws(() => createRelayAdapter({ url, store: {} }), /endpoint or token/);
});

function mediaBridge(overrides) {
  return createExpoAdapter({
    ...bridge,
    orbitMediaStatus: async () => status(0),
    ...overrides,
  }).media;
}

test("Expo media publishes recovered files before polling and keeps an independent wake", async () => {
  let calls = 0;
  const media = mediaBridge({
    orbitMediaPlan: async () => JSON.stringify({ installed: ["media:local"] }),
    addListener(event, callback) {
      assert.equal(event, "onMediaWake");
      callback();
      return {
        remove() {
          calls++;
        },
      };
    },
  });
  const detach = media.subscribe(() => calls++);
  assert.deepEqual(await media.local(), JSON.parse(status(0)));
  const page = await media.step(true, AbortSignal.timeout(1000));
  assert.deepEqual(page.keys, ["media", "media:local"]);
  assert(page.interrupted && page.more);
  detach();
  assert.equal(calls, 2);
});

for (const checked of [false, true])
  test("Expo media previews require a receipt, checked=" + checked, async () => {
    let cursor = 0;
    const media = mediaBridge({
      orbitMediaStatus: async () => status(cursor),
      orbitMediaPlan: async () =>
        JSON.stringify({
          cursor,
          checkpoint: checked ? digest(cursor) : undefined,
          packets: [packet(1)],
          want: "a".repeat(32),
        }),
      orbitRequest: async (_, endpoint, headers, input) => {
        assert.equal(endpoint, "https://example.test/v1/media");
        assert.equal(headers["Orbit-Accept-Packets"], "base64");
        const { packets, encoding } = JSON.parse(input);
        if (cursor) {
          assert.equal(encoding, "base64");
          assert.equal(packets[0].body, Buffer.from(packet(1).body, "hex").toString("base64"));
        }
        return ok({
          head: 3,
          encoding: "base64",
          changes: [{ id: packet(1).id, body: "AAECAwQFBgcICQoLDA3+/w==", cursor: cursor + 1 }],
          checkpoints: { end: digest(cursor + 1), head: digest(3) },
          preview: [{ ...entry(3), body: "AAECAwQFBgcICQoLDA3+/w==" }],
        });
      },
      orbitMediaJournal: async (request) => {
        const {
          action,
          cursor: next,
          packet: sealed,
          head,
          entries,
          checkpoint,
        } = JSON.parse(request);
        if (action === "preview") {
          assert.equal(head, 3);
          assert.equal(entries[0].cursor, 3);
          assert.equal(checkpoint, digest(3));
          return '{"changed":["media:early"]}';
        }
        assert.equal(action, "apply");
        assert.deepEqual(sealed, { id: packet(1).id, body: "000102030405060708090a0b0c0dfeff" });
        if (next === 2) return '{"invalidPacket":true}';
        cursor = next;
        return '{"changed":["media:ordered"]}';
      },
    });
    const step = () => media.step(false, AbortSignal.timeout(2000));
    const first = await step();
    assert.deepEqual(
      first.keys,
      checked ? ["media", "media:ordered", "media:early"] : ["media", "media:ordered"],
    );
    const second = await step();
    assert.equal(second.invalidPacket, 2);
    assert.equal(second.cursor, 1);
  });

test("Expo installs authenticated seed bytes and reports truncated downloads", async () => {
  const id = digest(3);
  let failure = false;
  const media = mediaBridge({
    orbitMediaPlan: async () => JSON.stringify({ cursor: 0, packets: [], seed: id }),
    orbitRequest: async (_, endpoint, headers, body) => {
      if (body) return ok({ head: 0, changes: [] });
      assert.equal(endpoint, "https://example.test/v1/objects/" + id);
      assert.deepEqual(headers, {});
      return {
        status: 200,
        headers: { "Content-Length": "29" },
        body: new Uint8Array(failure ? 28 : 29),
      };
    },
    orbitMediaSeed: async (key, bytes) => {
      assert.equal(key, id);
      if (failure) assert.equal(bytes, null);
      else assert.equal(bytes.byteLength, 29);
      return '{"changed":["media:seed"]}';
    },
  });
  const step = () => media.step(false, AbortSignal.timeout(1000));
  assert.deepEqual((await step()).keys, ["media", "media:seed"]);
  failure = true;
  await assert.rejects(step(), /Incomplete/);
});

test("the default fetch path installs inline bytes without a separate object request", async () => {
  const { installAttachments } = await import("../src/relay/attachments.ts");
  const keys = new Set();
  const inline = new Response(new Uint8Array(29), { headers: { "content-length": "29" } });
  await installAttachments(
    { token: digest(1), store: { seedChunk: () => ({ changed: ["media:installed"] }) } },
    new URL(url),
    { page: { seed: digest(4) }, changes: [], inline },
    keys,
    AbortSignal.timeout(1000),
  );
  assert.deepEqual([...keys], ["media:installed"]);
});

test("Expo preserves local counts when relay storage fills during an upload", async () => {
  const channel = createExpoCollection({
    ...bridge,
    orbitLocalStatus: async () => status(41),
    orbitRequest: async () => ({ status: 507, headers: {}, body: "" }),
  });
  const result = await channel.step(false, AbortSignal.timeout(1000));
  assert(result.serverStorageFull && !result.more && !result.changed);
  assert.equal(result.cursor, 41);
  assert.equal(result.pending, 2);
});

for (const scenario of [
  "fresh",
  "confirmed",
  "fork",
  "offline",
  "rebuild",
  "unconfirmed",
  "stalled",
]) {
  test("Expo stages snapshots before publication, " + scenario, async () => {
    const { installExpoSnapshot } = await import("@orbit/sync-client/expo");
    const rebuild = ["rebuild", "stalled", "unconfirmed"].includes(scenario);
    const confirmed = scenario !== "fresh" ? { cursor: 1, checkpoint: digest(1) } : undefined;
    const mode = rebuild ? "rebuild" : "pair";
    let cursor = 1;
    let requests = 0;
    const finished = [];
    const db = {
      async prepareOrbitSnapshot(kind, source) {
        assert.equal(kind, mode);
        assert.equal(source, "fixture");
        return JSON.stringify({ confirmed, url, rebuild, id: "staged" });
      },
      async orbitSnapshotRequest(id, headers, body) {
        assert.equal(id, "staged");
        const page = JSON.parse(body);
        assert.equal(page.checkpoint, digest(cursor));
        assert.equal(page.cursor, cursor);
        assert.equal(page.wait, false);
        const probe = requests++ === 0;
        if (probe) {
          assert.deepEqual(page.packets, []);
          if (scenario === "fork" || scenario === "offline")
            return { status: scenario === "fork" ? 412 : 503, headers: {}, body: "" };
        } else {
          assert(rebuild);
          assert.equal(page.packets.length, 1);
        }
        const head = scenario === "stalled" ? cursor : cursor + 1;
        return ok({
          encoding: "base64",
          delta: 1,
          head,
          changes:
            head === cursor
              ? []
              : [
                  {
                    ...entry(head),
                    body: Buffer.from(packet(head).body, "hex").toString("base64"),
                  },
                ],
          checkpoints: { end: digest(head), head: digest(head) },
        });
      },
      async orbitSnapshotPending(id) {
        assert.equal(id, "staged");
        return JSON.stringify({
          cursor,
          checkpoint: digest(cursor),
          packets: cursor < 3 ? [packet(cursor + 1)] : [],
        });
      },
      async orbitSnapshotApply(id, entries) {
        assert.equal(id, "staged");
        assert.deepEqual(JSON.parse(entries), begin(++cursor));
        return JSON.stringify({ changed: [], applied: 1 });
      },
      async orbitSnapshotStatus(id) {
        assert.equal(id, "staged");
        return JSON.stringify({
          cursor,
          pending: Number(scenario === "unconfirmed"),
          conflicts: 0,
        });
      },
      async finishOrbitSnapshot(id, publish) {
        finished.push([id, publish]);
      },
    };
    const run = installExpoSnapshot(db, mode, "fixture");
    const error = {
      fork: /different sync history/,
      offline: /503/,
      unconfirmed: /before all decisions/,
      stalled: /could not advance/,
    }[scenario];
    if (error) await assert.rejects(run, error);
    else await run;
    assert.deepEqual(finished, [["staged", !error]]);
    if (!rebuild) {
      assert.equal(cursor, 1);
      assert.equal(requests, Number(!!confirmed));
    }
    if (scenario === "rebuild") assert.equal(cursor, 3);
  });
}

test("Expo yields during a large apply and continues by ID without resending bytes", async () => {
  let cursor = 0,
    calls = 0;
  const collection = createExpoCollection({
    ...bridge,
    orbitLocalStatus: async () => status(cursor),
    orbitRequest: async () => ok({ head: 1, changes: [entry(1)] }),
    async orbitApply(payload) {
      const request = JSON.parse(payload);
      assert.deepEqual(
        request,
        calls ? { action: "continueApply", cursor: 1, id: packet(1).id } : begin(1),
      );
      if (++calls < 3)
        return JSON.stringify({ changed: [], preparing: true, waiting: calls === 1 });
      cursor = 1;
      return JSON.stringify({ changed: ["library"], queueUnchanged: false });
    },
  });
  const page = await collection.step(false, AbortSignal.timeout(2000));
  assert.equal(page.cursor, 1);
  assert.equal(page.activeChanged, true);
  assert.equal(calls, 3);
});
