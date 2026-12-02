import assert from "node:assert/strict";
import test from "node:test";
import type { Call } from "@orbit/contracts";
import { listen } from "../src/server.ts";
test("browser toggle API rejects invalid targets before mutation", async () => {
  let calls = 0;
  let valid: object = { mode: "notes", ids: [11, 12], currentId: 12, action: "flag", flag: 7 };
  const call: Call = async (command, input) => {
    assert.equal(command, "toggleBrowserCards");
    assert.deepEqual(input, valid);
    calls++;
    return { changed: 4 } as never;
  };
  const server = await listen(call, false);
  try {
    const url = new URL(server.url);
    const post = (input: unknown) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
        },
        body: JSON.stringify({ command: "toggleBrowserCards", input }),
      });
    for (const input of [
      null,
      {},
      { ...valid, mode: "invalid" },
      { ...valid, ids: [] },
      { ...valid, currentId: 99 },
      { ...valid, ids: [-1], currentId: -1 },
      { ...valid, flag: 0 },
      { ...valid, flag: 8 },
      { ...valid, action: "delete" },
    ])
      assert.equal((await post(input)).status, 400);
    assert.equal(calls, 0);
    assert.equal((await post(valid)).status, 200);
    assert.equal(calls, 1);
    valid = { mode: "cards", ids: [11, 12], currentId: 11, action: "mark" };
    assert.equal((await post(valid)).status, 200);
    assert.equal(calls, 2);
  } finally {
    await server.close();
  }
});
