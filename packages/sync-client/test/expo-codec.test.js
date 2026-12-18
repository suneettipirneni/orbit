import assert from "node:assert/strict";
import { test } from "node:test";
import { selectBinaryCodec } from "@orbit/sync-client/expo";
import { pack, unpack } from "../src/relay/packet-encoding.ts";

test("Expo Buffer codec matches native bytes for every tail and rejects noncanonical packets", () => {
  const codec = selectBinaryCodec({}, Buffer);

  for (const n of [1, 2, 3, 4, 5, 6, 16, 256, 257, 258, 131072]) {
    const bytes = Buffer.from(Array.from({ length: n }, (_, i) => i));
    const hex = bytes.toString("hex");
    const encoded = bytes.toString("base64");
    assert.equal(pack({ id: "a", body: hex }, codec).body, encoded);
    assert.equal(unpack(encoded, 2 * n, codec), hex);
    assert.throws(() => unpack(encoded, 2 * n - 1, codec));
  }
  for (const invalid of [
    "AA==\n",
    "AB==",
    "AAB=",
    "+=//",
    "A_AA",
    "=AAA",
    "A===",
    "AA\u0100A",
    "A\u0100AA",
    "AA",
  ]) {
    assert.throws(() => unpack(invalid, 64, codec));
  }
  assert.throws(() => pack({ id: "a", body: "abcd00z1" }, codec));
});
