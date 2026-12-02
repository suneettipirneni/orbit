import assert from "node:assert/strict";
import test from "node:test";
import type { Call } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("branch move API rejects malformed targets and operation tickets before dispatch", async () => {
  const calls: { command: string; input: unknown }[] = [];
  const call: Call = async (command, input) => {
    calls.push({ command, input });
    return null as never;
  };
  const server = await listen(call, false);
  try {
    const url = new URL(server.url);
    const post = (command: string, input: unknown) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
        },
        body: JSON.stringify({ command, input }),
      });
    const valid = { deckIds: [11, 12], parentId: 13 };
    for (const input of [
      null,
      {},
      { ...valid, deckIds: [] },
      { ...valid, deckIds: ["11"] },
      { ...valid, deckIds: [-1] },
      { ...valid, deckIds: [1.5] },
      { ...valid, parentId: 0 },
      { ...valid, parentId: "13" },
      { deckIds: [11] },
    ])
      assert.equal((await post("previewMoveDeckBranches", input)).status, 400);
    for (const command of ["moveDeckBranches", "undoMoveDeckBranches"])
      for (const ticket of [null, "", "not-a-ticket", "a".repeat(31)])
        assert.equal((await post(command, { ticket })).status, 400);
    assert.equal(calls.length, 0);
    assert.equal((await post("previewMoveDeckBranches", valid)).status, 200);
    assert.deepEqual(calls[0], { command: "previewMoveDeckBranches", input: valid });
    const top = { ...valid, parentId: null };
    assert.equal((await post("previewMoveDeckBranches", top)).status, 200);
    assert.deepEqual(calls[1].input, top);
    for (const command of ["moveDeckBranches", "undoMoveDeckBranches"]) {
      const input = { ticket: "a".repeat(32) };
      assert.equal((await post(command, input)).status, 200);
      assert.deepEqual(calls.at(-1), { command, input });
    }
  } finally {
    await server.close();
  }
});
