import test from "node:test";
import assert from "node:assert/strict";
import { createRelayAdapter } from "../src/index.ts";
import { pack, unpack } from "../src/relay/packet-encoding.ts";

const url = "https://example.test/v1/changes";
const token = "a".repeat(64);
const packet = { id: "f".repeat(24), body: "000102030405060708090a0b0c0dfeff" };
const base64 = "AAECAwQFBgcICQoLDA3+/w==";

test("transport codec preserves bytes and refuses malformed packets", () => {
  assert.deepEqual(pack(packet), { id: packet.id, body: base64 });
  assert.equal(unpack(base64), packet.body);
  for (const body of ["01a", "00zz", "ABCD"]) assert.throws(() => pack({ body }));
  for (const body of ["AA", "AA==\n", "AB==", "_w=="]) assert.throws(() => unpack(body));
  assert.throws(() => unpack(base64, 30));
});

test("downgrade after negotiation retries the original queue in hex and preserves echo verdicts", async () => {
  const sent = [];
  const adapter = createRelayAdapter({
    url,
    token,
    store: { pending: () => ({ cursor: 0, packets: [packet] }) },
    fetch: async (_, init) => {
      assert.equal(init.headers["Orbit-Accept-Packets"], "base64");
      sent.push(JSON.parse(init.body));
      if (sent.length === 2) return new Response(null, { status: 422 });
      const changes = [{ id: packet.id, cursor: 1, verdict: "conflict", echo: true }];
      return Response.json({
        head: 1,
        changes,
        delta: 1,
        encoding: sent.length === 1 ? "base64" : undefined,
      });
    },
  });
  const next = () => adapter.exchange(AbortSignal.timeout(2000));
  const receipt = await next();
  assert.deepEqual(receipt.changes, [{ ...packet, cursor: 1, verdict: "conflict" }]);
  await assert.rejects(next(), /422/);
  assert.deepEqual((await next()).changes, receipt.changes);
  assert.deepEqual(
    sent.map((row) => row.packets[0].body),
    [packet.body, base64, packet.body],
  );
  assert.deepEqual(
    sent.map((row) => row.encoding),
    [undefined, "base64", undefined],
  );
});

test("a bad encoded tail rejects the entire page before applying any changes", async () => {
  const first = { id: packet.id, cursor: 1, body: base64, verdict: "accepted" };
  let applied = 0;
  for (const encoding of ["base64", "unknown"]) {
    const adapter = createRelayAdapter({
      url,
      token,
      store: {
        pending: () => ({ cursor: 0, packets: [] }),
        apply: () => {
          applied++;
          return { changed: [] };
        },
      },
      fetch: async () =>
        Response.json({
          encoding,
          head: 2,
          changes: [first, { ...first, id: "e".repeat(24), cursor: 2, body: "not base64" }],
        }),
    });
    await assert.rejects(adapter.step(false, AbortSignal.timeout(1000)), /sync/);
  }
  assert.equal(applied, 0);
});

test("media preview decoding is independent of committed entries", async () => {
  for (const good of [true, false]) {
    const adapter = createRelayAdapter({
      url,
      token,
      channel: "media",
      store: { pending: () => ({ cursor: 0, packets: [], want: "e".repeat(32) }), preview() {} },
      fetch: async () =>
        Response.json({
          encoding: "base64",
          head: 2,
          changes: [{ id: packet.id, cursor: 1, body: base64 }],
          preview: [{ id: packet.id, cursor: 2, body: good ? base64 : "?" }],
        }),
    });
    const result = await adapter.exchange(AbortSignal.timeout(1000));
    assert.deepEqual(result.changes, [{ ...packet, cursor: 1 }]);
    assert.deepEqual(result.preview, good ? [{ ...packet, cursor: 2 }] : undefined);
  }
});

test("invalid preview positions and noncanonical hex discard the entire shortcut", async () => {
  const { unpackPreview } = await import("../src/relay/packet-encoding.ts");
  const row = { ...packet, cursor: 1 };
  for (const invalid of [{ cursor: 0 }, { id: "missing" }, { body: "ab1" }, { body: "AB" }])
    assert.equal(unpackPreview([row, { ...row, ...invalid }], false), undefined);
});
