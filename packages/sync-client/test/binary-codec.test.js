import test from "node:test";
import assert from "node:assert/strict";
import { selectBinaryCodec } from "../src/relay/binary-codec.ts";

// Exercise the browser contract even on Node releases that only ship
// Buffer. Keep the fixture local so parallel tests see the real runtime.
function binary(bytes) {
  return {
    toBase64: () => bytes.toString("base64"),
    toHex: () => bytes.toString("hex"),
  };
}
const arrays = {
  fromHex: (hex) => binary(Buffer.from(hex, "hex")),
  fromBase64: (text) => binary(Buffer.from(text, "base64")),
};
test("typed arrays and Buffer agree on every byte and reject noncanonical padding", () => {
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const hex = bytes.toString("hex");
  const base64 = bytes.toString("base64");
  for (const codec of [selectBinaryCodec(arrays), selectBinaryCodec({}, Buffer)]) {
    assert.equal(codec.encode(hex), base64);
    assert.equal(codec.decode(base64), hex);
    assert.equal(codec.decode("AB=="), undefined);
  }
});
test("broken native conversion falls back to Buffer or leaves wire packets in hex", () => {
  for (const fromBase64 of [
    () => ({ toHex: () => "VfVf" }),
    () => {
      throw Error("unsupported");
    },
  ]) {
    const broken = { ...arrays, fromBase64 };
    assert.equal(selectBinaryCodec(broken), undefined);
    assert.equal(selectBinaryCodec(broken, Buffer).decode("/w=="), "ff");
  }
});
