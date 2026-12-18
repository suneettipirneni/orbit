import assert from "node:assert/strict";
import test from "node:test";

// This file runs in a separate Node test process. Load the transport
// with the capabilities of a JS runtime that has neither Buffer nor
// the newer typed array methods. Restore the globals before using HTTP.
test("a host without binary codecs keeps queued packets and responses in hex", async () => {
  const buffer = globalThis.Buffer;
  const fromHex = Object.getOwnPropertyDescriptor(Uint8Array, "fromHex");
  async function load() {
    try {
      globalThis.Buffer = undefined;
      delete Uint8Array.fromHex;
      return await import("../src/relay/transport.ts");
    } finally {
      globalThis.Buffer = buffer;
      if (fromHex) Object.defineProperty(Uint8Array, "fromHex", fromHex);
    }
  }
  const { createTransport } = await load();
  const { pack } = await import("../src/relay/packet-encoding.ts");
  const packet = { id: "a".repeat(24), body: "cd".repeat(32) };
  assert.throws(() => pack(packet), /Missing sync packet encoder/);
  const { requestPage } = createTransport({
    url: "https://example.test/v1/changes",
    token: "1".repeat(64),
    store: {},
    async fetch(_, request) {
      assert.equal(request.headers["Orbit-Accept-Packets"], undefined);
      assert.deepEqual(JSON.parse(request.body).packets, [packet]);
      return Response.json({ head: 1, changes: [{ ...packet, cursor: 1, verdict: "accepted" }] });
    },
  });
  const reply = await requestPage(
    { cursor: 0, packets: [packet] },
    AbortSignal.timeout(1000),
    false,
    false,
  );
  assert.equal(reply.changes[0].body, packet.body);
});
