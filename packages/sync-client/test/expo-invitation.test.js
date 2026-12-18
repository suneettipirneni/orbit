import assert from "node:assert/strict";
import test from "node:test";
import { readExpoInvitation } from "@orbit/sync-client/expo";

test("read a bounded picker file before passing invitation text to the installer", async () => {
  const bytes = new TextEncoder().encode('{"version":2}');
  let reads = 0;
  const file = {
    uri: "file:///cache/invitation",
    size: bytes.length,
    async bytes() {
      reads++;
      return bytes;
    },
  };
  await assert.rejects(readExpoInvitation(file, "deck.apkg"), /local/);
  await assert.rejects(
    readExpoInvitation({ ...file, uri: "https://example.org" }, "join.orbit"),
    /local/,
  );
  for (const size of [0, 4097]) {
    await assert.rejects(readExpoInvitation({ ...file, size }, "join.orbit"), /size/);
  }
  assert.equal(reads, 0);
  assert.equal(await readExpoInvitation(file, "join.ORBIT"), '{"version":2}');
  await assert.rejects(readExpoInvitation({ ...file, size: 4096 }, "join.orbit"), /changed/);
});
