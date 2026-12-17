import assert from "node:assert/strict";
import { test } from "node:test";
import qrcode from "qrcode-generator";
import jsQR from "jsqr";
import { scanInvitation, pairingCode, drawCode, type Invitation } from "@orbit/study-sync/pairing";

const invite: Invitation = {
  version: 2,
  url: "https://example.org/c/" + "a".repeat(64) + "/v1/changes",
  token: "b".repeat(64),
  manifest: "c".repeat(64),
  secret: Buffer.alloc(32).toString("base64"),
};
test("rendered pairing modules survive camera decoding", () => {
  const qr = qrcode(0, "M");
  qr.addData(pairingCode(invite), "Byte");
  qr.make();
  const { path, viewBox } = drawCode(qr);
  const size = Number(viewBox.split(" ")[2]) * 4;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let row = 0; row < 4; row++) {
      const offset = ((Number(y) * 4 + row) * size + Number(x) * 4) * 4;
      pixels.fill(0, offset, offset + 16);
    }
  }
  const result = jsQR(pixels, size, size);
  assert(result);
  assert.deepEqual(scanInvitation(result.data), invite);
});
test("reject arbitrary links, malformed tokens and insecure remote servers", () => {
  assert.throws(() => scanInvitation(invite.url));
  for (const change of [
    { token: "invalid" },
    { secret: "invalid" },
    { url: "http://example.org/v1/changes" },
    { url: "https://user@example.org/v1/changes" },
  ]) {
    assert.throws(() => pairingCode({ ...invite, ...change }));
  }
});
