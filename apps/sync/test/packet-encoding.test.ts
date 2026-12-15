import assert from "node:assert/strict";
import test from "node:test";
import { fixture, grade } from "./fixture.ts";

test("the Rust log deduplicates mixed encodings and rejects a damaged upload atomically", async (t) => {
  const { mac, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  grade(author.db, "good");
  const [packet] = author.pending().packets;
  const encoded = { id: packet.id, body: Buffer.from(packet.body, "hex").toString("base64") };
  const send = (packets: (typeof packet)[], encoding?: string, accept = false) =>
    fetch(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.token,
        ...(accept ? { "Orbit-Accept-Packets": "base64" } : {}),
      },
      body: JSON.stringify({ protocol: 2, cursor: 0, packets, encoding }),
    });
  assert.equal((await send([encoded, { ...encoded, body: "AB==" }], "base64")).status, 400);
  assert.equal((await send([packet], "unknown")).status, 422);
  assert.equal((await (await send([])).json()).head, 0);
  // The response capability and upload format are independent. A proxy
  // may strip the request header without affecting a committed upload.
  const legacy = await (await send([encoded], "base64")).json();
  assert.equal(legacy.encoding, undefined);
  assert.deepEqual(legacy.changes, [{ ...packet, cursor: 1, verdict: "accepted" }]);
  const compact = await (await send([packet], undefined, true)).json();
  assert.equal(compact.encoding, "base64");
  assert.equal(compact.head, 1);
  assert.deepEqual(compact.changes, [{ ...encoded, cursor: 1, verdict: "accepted" }]);
  const changed = Buffer.from(encoded.body, "base64");
  changed[changed.length - 1] ^= 1;
  assert.equal(
    (await send([{ ...encoded, body: changed.toString("base64") }], "base64")).status,
    409,
  );
  await author.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(author.status(), { cursor: 1, pending: 0, conflicts: 0 });
});

test(
  "Chrome round-trips the largest ordinary fragment without Node globals",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 20000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { readFileSync } = await import("node:fs");
    const { randomBytes } = await import("node:crypto");
    const { stripTypeScriptTypes } = await import("node:module");
    // Run only the browser codec. Stripping its type-only imports keeps
    // the test independent of generated files and of Node globals.
    const source = Buffer.from(
      stripTypeScriptTypes(
        readFileSync(
          new URL("../../../packages/sync-client/src/relay/packet-encoding.ts", import.meta.url),
          "utf8",
        ),
      ),
    );
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const bytes = randomBytes(120 * 1024);
    const value = await page.evaluate(
      async ({ url, hex }) => {
        const { pack, unpack, supportsBase64 } = await import(url);
        if (!supportsBase64 || "Buffer" in globalThis)
          throw Error("Expected native typed-array codecs");
        const { body } = pack({ id: "0".repeat(24), body: hex });
        return { body, decoded: unpack(body) };
      },
      {
        url: "data:text/javascript;base64," + source.toString("base64"),
        hex: bytes.toString("hex"),
      },
    );
    assert.equal(value.body, bytes.toString("base64"));
    assert.equal(value.decoded, bytes.toString("hex"));
  },
);
