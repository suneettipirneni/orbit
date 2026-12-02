import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "../src/index.ts";

test("background RPCs use the open collection and preserve protobuf values and error codes", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "orbit-background-rpc-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  using core = openCollection(join(directory, "collection.anki2"), { create: true });
  const input = { did: "1" };
  assert.deepEqual(
    await core.invokeAsync("GetDeckLegacy", input),
    core.invoke("GetDeckLegacy", input),
  );
  await assert.rejects(core.invokeAsync("GetCard", { cid: "9223372036854775807" }), {
    code: "ANKI_NOT_FOUND_ERROR",
  });
  await assert.rejects(core.invokeAsync("InvalidMethod"), { code: "ANKI_BINDING" });
});

test(
  "a pending sync can report progress and be aborted on the same collection",
  { timeout: 15000 },
  async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "orbit-sync-rpc-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    assert(address && typeof address === "object");
    const core = openCollection(join(directory, "collection.anki2"), { create: true });
    const request = once(server, "request", { signal: AbortSignal.timeout(8000) });
    const endpoint = "http://127.0.0.1:" + address.port + "/";
    const sync = core.invokeAsync("SyncCollection", {
      auth: { hkey: "test", endpoint, ioTimeoutSecs: 5 },
    });
    try {
      await Promise.race([
        request,
        sync.then(() => assert.fail("Sync completed before receiving the request")),
      ]);
      assert.throws(() => core.close(), /pending/);
      assert.throws(() => core.invokeRaw("CloseCollection", Buffer.alloc(0)), /pending/);
      await assert.rejects(core.invokeAsync("CloseCollection"), /pending/);
      assert.equal(typeof core.invoke("LatestProgress"), "object");
      assert.equal(core.invoke<{ active: boolean }>("MediaSyncStatus").active, false);
      core.invoke("AbortSync");
      await assert.rejects(sync, { code: "ANKI_INTERRUPTED" });
      assert.deepEqual(core.query("SELECT count(*) FROM col"), [[1]]);
    } finally {
      core.invoke("AbortSync");
      server.closeAllConnections();
      await sync.catch(() => {});
      core.close();
    }
    await assert.rejects(core.invokeAsync("LatestProgress"), /closed/);
  },
);
