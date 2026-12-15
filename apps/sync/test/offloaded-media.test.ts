import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { manage, verifier } from "../pairing/grants.ts";
import { startRelay } from "./fixture.ts";
import { published } from "./blob-storage-fixture.ts";

const packet = { id: "a".repeat(24), body: "bc".repeat(96 * 1024) };

async function offloaded(
  t: TestContext,
  packets = [packet],
  headers: Record<string, string> = {},
  beforeRead: (key: string) => Promise<number> = async () => 200,
) {
  const { relay, run, bucket, blobs, owner, installed, cleanup, server } = await published(
    t,
    beforeRead,
  );
  const token = installed().token;
  const backup = relay + "-snapshot";
  const target = relay + "-packed";
  function exchange(
    url: string,
    cursor: number,
    packets: (typeof packet)[] = [],
    headers: Record<string, string> = {},
    signal?: AbortSignal,
  ) {
    return fetch(new URL("/v1/media", url), {
      signal,
      method: "POST",
      headers: {
        ...headers,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "orbit-accept-packets": "base64",
      },
      body: JSON.stringify({ cursor, packets }),
    });
  }
  assert.equal((await exchange(server.url, 0, packets, headers)).status, 200);
  await run("--backup", relay, backup);
  const oldKeys = new Set(bucket.keys());
  await run("--restore-packed", backup, target, "--offload-media");
  const added = [...bucket.keys()].filter((key) => !oldKeys.has(key));
  const next = await startRelay(cleanup, target, 0, { blobs });
  await manage({ ...owner, url: next.url }, { action: "resume", id: verifier(token).slice(0, 16) });
  return { run, bucket, owner, cleanup, token, added, exchange, next, backup, target };
}

test("packed media offloads historical bytes and backs up for offline recovery", async (t) => {
  const { run, bucket, owner, cleanup, token, added, exchange, next, backup, target } =
    await offloaded(t);
  assert.equal(added.length, 1);
  const key = added[0]!;
  const bytes = Buffer.from(packet.body, "hex");
  assert.deepEqual(bucket.get(key), bytes);
  const replay = await exchange(next.url, 0, [packet]);
  assert.equal(replay.status, 200);
  const page = await replay.json();
  assert.equal(page.head, 1);
  assert.equal(page.changes[0].body, bytes.toString("base64"));

  // A bucket outage affects readers of that prefix only. An up-to-date
  // phone can still commit new recordings and retry old receipts.
  bucket.delete(key);
  assert.equal((await exchange(next.url, 0)).status, 502);
  const newer = { id: "b".repeat(24), body: "ef".repeat(40) };
  const write = await exchange(next.url, 1, [packet, newer]);
  assert.equal(write.status, 200);
  assert.equal((await write.json()).head, 2);
  await assert.rejects(run("--backup", target, backup + "-failed"), /offloaded media/);
  assert.equal(existsSync(join(backup + "-failed", "orbit-backup-v1.sha256")), false);
  bucket.set(key, bytes);
  await run("--backup", target, backup + "-full");
  bucket.clear();
  await run("--restore", backup + "-full", target + "-local");
  const local = await startRelay(cleanup, target + "-local");
  await manage(
    { ...owner, url: local.url },
    { action: "resume", id: verifier(token).slice(0, 16) },
  );
  const offline = await exchange(local.url, 0);
  assert.equal(offline.status, 200);
  assert.deepEqual(
    (await offline.json()).changes.map((row: { body: string }) => row.body),
    [bytes.toString("base64"), Buffer.from(newer.body, "hex").toString("base64")],
  );
});

test("a stalled preview cannot withhold a ready ordered page", { timeout: 15000 }, async (t) => {
  const label = "d".repeat(32);
  const second = { id: "b".repeat(24), body: "ed".repeat(96 * 1024) };
  const index = { "orbit-media-index": "0".repeat(57) + label + second.id + "1" };
  const release = Promise.withResolvers<void>();
  let blocked = "";
  let attempted = false;
  const { exchange, next, bucket, added } = await offloaded(
    t,
    [packet, second],
    index,
    async (key) => {
      if (key === blocked) {
        attempted = true;
        await release.promise;
      }
      return 200;
    },
  );
  const want = { "orbit-media-want": label };
  const previewKey = added.find((key) => bucket.get(key)?.equals(Buffer.from(second.body, "hex")));
  assert.ok(previewKey);
  blocked = previewKey;
  try {
    // The first packet fits. The second is beyond the page budget and
    // may appear only as an optional preview. Keep its GET pending until
    // we receive the first page, to avoid racing arbitrary provider delays.
    const result = await exchange(next.url, 0, [], want, AbortSignal.timeout(2500));
    assert.equal(result.status, 200);
    const page = await result.json();
    assert.ok(attempted);
    assert.equal(page.head, 2);
    assert.equal(page.changes.length, 1);
    assert.equal(page.changes[0].cursor, 1);
    assert.equal(page.preview, undefined);
  } finally {
    release.resolve();
  }
  const resumed = await exchange(next.url, 1);
  assert.equal(
    (await resumed.json()).changes[0].body,
    Buffer.from(second.body, "hex").toString("base64"),
  );
});
