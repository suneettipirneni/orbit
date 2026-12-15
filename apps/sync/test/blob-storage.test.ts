import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { manage, verifier } from "../pairing/grants.ts";
import { grade, startRelay } from "./fixture.ts";
import { audio, photo, seeded } from "./initial-media-fixture.ts";

// Exercise the SDK's real S3 transport on loopback. The test endpoint sees
// only signed requests for digest keys. No cloud account or real data.
async function published(t: TestContext, beforeRead: (key: string) => Promise<number>) {
  const seed = await seeded(t);
  const { server, cleanup, objects, pair } = seed;
  await server.close();
  const relay = dirname(objects);
  const bucket = new Map<string, Buffer>();
  const endpoint = createServer(async (req, res) => {
    assert.match(req.headers.authorization ?? "", /^AWS4-HMAC-SHA256 Credential=fixture\//);
    const key = req.url!;
    assert.match(key, /^\/private\/orbit\/[a-f0-9]{64}$/);
    if (req.method === "PUT") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      bucket.set(key, Buffer.concat(chunks));
      res.writeHead(200, { ETag: '"test"' }).end();
      return;
    }
    assert.equal(req.method, "GET");
    const status = await beforeRead(key);
    if (status !== 200) {
      res.writeHead(status).end();
      return;
    }
    const bytes = bucket.get(key)!;
    res
      .writeHead(200, {
        "Content-Length": bytes.length,
        "Last-Modified": new Date().toUTCString(),
        ETag: '"test"',
      })
      .end(bytes);
  });
  endpoint.listen(0, "127.0.0.1");
  await once(endpoint, "listening");
  t.after(() => {
    endpoint.close();
    endpoint.closeAllConnections();
  });
  const address = endpoint.address();
  assert(address && typeof address !== "string");
  const blobs = {
    ORBIT_BLOB_URL: "s3://private/orbit",
    AWS_ENDPOINT: "http://127.0.0.1:" + address.port,
    AWS_ENDPOINT_URL_S3: "http://127.0.0.1:" + address.port,
    AWS_REGION: "us-east-1",
    AWS_ALLOW_HTTP: "true",
    AWS_ACCESS_KEY_ID: "fixture",
    AWS_SECRET_ACCESS_KEY: "local-only",
  };
  const binary =
    process.env.ORBIT_SYNC_BINARY ??
    fileURLToPath(new URL("../target/debug/orbit-sync", import.meta.url));
  await promisify(execFile)(binary, ["--publish-blobs", relay], { env: blobs });
  assert.equal(bucket.size, readdirSync(objects).length);
  for (const id of readdirSync(objects))
    assert.deepEqual(bucket.get("/private/orbit/" + id), readFileSync(join(objects, id)));
  renameSync(objects, objects + ".offline");
  await startRelay(cleanup, relay, Number(new URL(server.url).port), { blobs });
  await pair();
  const run = (...args: string[]) => promisify(execFile)(binary, args, { env: blobs });
  return { ...seed, relay, bucket, run };
}

test(
  "a failed cloud object yields to another attachment until retry",
  { timeout: 25000 },
  async (t) => {
    let unavailable = "";
    const { open, path, sound } = await published(t, async (key) =>
      basename(key) === unavailable ? 403 : 200,
    );
    unavailable = basename(sound);
    const receiver = open();
    receiver.prioritize(["[sound:turn.mp3]"]);
    await assert.rejects(receiver.step(false), /Initial attachment download failed/);
    assert.equal((await receiver.status()).seedRemaining, 2);
    // The journal must get a chance to record which file failed. Otherwise
    // the same high-priority sound will stall every subsequent download.
    for (let i = 0; i < 3; i++) await receiver.step(false);
    assert.deepEqual(readFileSync(path("background.bin")), photo);
    unavailable = "";
    assert.deepEqual((await receiver.step(false)).keys, ["media", "media:turn.mp3"]);
    assert.deepEqual(readFileSync(path("turn.mp3")), audio);
  },
);

test(
  "a full set of slow bucket reads leaves room for grades and revocation",
  { timeout: 25000 },
  async (t) => {
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let hold = false;
    let outstanding = 32;
    function admittedOrBusy() {
      if (--outstanding === 0) started.resolve();
    }
    const { server, owner, installed, sound, target } = await published(t, async () => {
      if (hold) {
        admittedOrBusy();
        await release.promise;
      }
      return 200;
    });
    using db = openCollection(join(target, "collection.anki2"));
    const client = replica(db, installed());
    const token = installed().token;
    hold = true;
    // Every request has either reached the bucket or been turned away.
    // No timer is needed to guess whether the pool is full.
    const reads = Array.from({ length: 32 }, async () => {
      const result = await fetch(new URL("/v1/objects/" + basename(sound), server.url), {
        headers: { Authorization: "Bearer " + token },
      });
      if (result.status === 429) admittedOrBusy();
      return result.status;
    });
    try {
      await started.promise;
      grade(db, "easy");
      assert.equal((await client.step(false, AbortSignal.timeout(4000))).pending, 0);
      await manage(owner, { action: "revoke", id: verifier(token).slice(0, 16) });
    } finally {
      release.resolve();
      await Promise.allSettled(reads);
    }
    const statuses = await Promise.all(reads);
    assert.equal(statuses.filter((status) => status === 401).length, 16);
    assert.equal(statuses.filter((status) => status === 429).length, 16);
  },
);

test("a cloud-backed relay can recover its missing seed into an offline backup", async (t) => {
  const { relay, bucket, objects, run, sound } = await published(t, async () => 200);
  const backup = join(relay, "..", "backup");
  await run("--backup", relay, backup);
  const ids = readdirSync(objects + ".offline").sort();
  assert.deepEqual(readdirSync(join(backup, "objects")).sort(), ids);
  for (const id of ids) {
    assert.deepEqual(
      readFileSync(join(backup, "objects", id)),
      readFileSync(join(objects + ".offline", id)),
    );
  }
  // A damaged remote copy must never produce a valid backup seal. The
  // previously sealed backup remains independently usable without a bucket.
  const key = "/private/orbit/" + basename(sound);
  bucket.set(key, Buffer.alloc(128));
  const broken = backup + "-damaged";
  await assert.rejects(run("--backup", relay, broken), /published blob/);
  assert.equal(existsSync(join(broken, "orbit-backup-v1.sha256")), false);
  assert.equal(existsSync(objects), false);
  bucket.clear();
  await run("--verify", backup);
  await run("--restore", backup, backup + "-restored");
  assert.deepEqual(readdirSync(join(backup + "-restored", "objects")).sort(), ids);
});

test("backups fetch only missing blobs and republishing cannot forget them", async (t) => {
  const reads: string[] = [];
  const { relay, objects, run, sound } = await published(t, async (key) => {
    reads.push(basename(key));
    return 200;
  });
  renameSync(objects + ".offline", objects);
  reads.length = 0;
  const backup = join(relay, "..", "backup");
  await run("--backup", relay, backup);
  assert.deepEqual(reads, []);
  renameSync(sound, join(relay, "missing"));
  await assert.rejects(run("--publish-blobs", relay), /blob inventory/);
  await run("--backup", relay, backup + "-partial");
  assert.deepEqual(reads, [basename(sound)]);
  renameSync(join(relay, "blob-inventory.sha256"), join(relay, "lost"));
  await assert.rejects(run("--backup", relay, backup + "-legacy"), /--publish-blobs/);
});
