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

// The SDK sends real provider requests to a disposable loopback server.
// The Google emulator omits OAuth. No test requires cloud credentials.
function providers(endpoint: string): Record<"s3" | "gs" | "az", Record<string, string>> {
  return {
    s3: {
      ORBIT_BLOB_URL: "s3://private/orbit",
      AWS_ENDPOINT_URL_S3: endpoint,
      AWS_REGION: "us-east-1",
      AWS_ALLOW_HTTP: "true",
      AWS_ACCESS_KEY_ID: "fixture",
      AWS_SECRET_ACCESS_KEY: "local-only",
    },
    gs: {
      ORBIT_BLOB_URL: "gs://private/orbit",
      GOOGLE_BASE_URL: endpoint,
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({
        private_key: "unused",
        private_key_id: "unused",
        client_email: "fixture@example.invalid",
        disable_oauth: true,
      }),
    },
    az: {
      ORBIT_BLOB_URL: "az://private/orbit",
      AZURE_STORAGE_ENDPOINT: endpoint,
      AZURE_STORAGE_ACCOUNT_NAME: "fixture",
      AZURE_STORAGE_ACCOUNT_KEY: Buffer.alloc(32, 7).toString("base64"),
      AZURE_ALLOW_HTTP: "true",
    },
  };
}

async function published(
  t: TestContext,
  beforeRead: (key: string) => Promise<number>,
  provider: keyof ReturnType<typeof providers> = "s3",
) {
  const seed = await seeded(t);
  const { server, cleanup, objects, pair } = seed;
  await server.close();
  const relay = dirname(objects);
  const bucket = new Map<string, Buffer>();
  const endpoint = createServer(async (req, res) => {
    if (provider === "s3")
      assert.match(req.headers.authorization ?? "", /^AWS4-HMAC-SHA256 Credential=fixture\//);
    if (provider === "az") assert.match(req.headers.authorization ?? "", /^SharedKey fixture:/);
    // Google's XML API escapes the slash between prefix and digest.
    const key = decodeURIComponent(req.url!);
    assert.match(key, /^\/private\/orbit\/[a-f0-9]{64}$/);
    if (req.method === "PUT") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      bucket.set(key, Buffer.concat(chunks));
      res
        .writeHead(provider === "az" ? 201 : 200, { "x-goog-generation": "1", ETag: '"test"' })
        .end();
      return;
    }
    assert.equal(req.method, "GET");
    const status = await beforeRead(key);
    if (status !== 200) {
      res.writeHead(status).end();
      return;
    }
    const bytes = bucket.get(key);
    if (!bytes) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, {
        "x-goog-generation": "1",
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
  const blobs = providers("http://127.0.0.1:" + address.port)[provider];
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
  return { ...seed, relay, bucket, run, blobs };
}

for (const provider of ["gs", "az"] as const) {
  test(
    provider + " serves the encrypted seed and attachments with no local objects",
    { timeout: 15000 },
    async (t) => {
      const { open, path } = await published(t, async () => 200, provider);
      const receiver = open();
      for (let i = 0; i < 5 && (await receiver.status()).seedRemaining; i++) {
        await receiver.step(false);
      }
      assert.equal((await receiver.status()).seedRemaining, undefined);
      assert.deepEqual(readFileSync(path("turn.mp3")), audio);
      assert.deepEqual(readFileSync(path("background.bin")), photo);
    },
  );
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

test("packed media offloads historical bytes and backs up for offline recovery", async (t) => {
  const { relay, run, bucket, blobs, owner, installed, cleanup, server } = await published(
    t,
    async () => 200,
  );
  const token = installed().token;
  const packet = { id: "a".repeat(24), body: "bc".repeat(96 * 1024) };
  const backup = relay + "-snapshot";
  const target = relay + "-packed";
  function exchange(url: string, cursor: number, packets: (typeof packet)[] = []) {
    return fetch(new URL("/v1/media", url), {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        "orbit-accept-packets": "base64",
      },
      body: JSON.stringify({ cursor, packets }),
    });
  }
  assert.equal((await exchange(server.url, 0, [packet])).status, 200);
  await run("--backup", relay, backup);
  const oldKeys = new Set(bucket.keys());
  await run("--restore-packed", backup, target, "--offload-media");
  const added = [...bucket.keys()].filter((key) => !oldKeys.has(key));
  assert.equal(added.length, 1);
  const key = added[0]!;
  const bytes = Buffer.from(packet.body, "hex");
  assert.deepEqual(bucket.get(key), bytes);
  const next = await startRelay(cleanup, target, 0, { blobs });
  await manage({ ...owner, url: next.url }, { action: "resume", id: verifier(token).slice(0, 16) });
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
