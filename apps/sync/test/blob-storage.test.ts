import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { manage, verifier } from "../pairing/grants.ts";
import { grade } from "./fixture.ts";
import { audio, photo } from "./initial-media-fixture.ts";
import { published } from "./blob-storage-fixture.ts";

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

test("a successful upload with damaged readback cannot advance the seed inventory", async (t) => {
  const bytes = Buffer.alloc(128, 7);
  const id = createHash("sha256").update(bytes).digest("hex");
  let corrupt: ((key: string) => void) | undefined;
  const { relay, objects, run, bucket } = await published(t, async (key) => {
    if (basename(key) === id) corrupt?.(key);
    return 200;
  });
  renameSync(objects + ".offline", objects);
  const inventory = join(relay, "blob-inventory.sha256");
  const original = readFileSync(inventory);
  writeFileSync(join(objects, id), bytes);
  // The bucket acknowledges the PUT, then serves different bytes with
  // exactly the same length. Only a digest check can catch this.
  corrupt = (key) => bucket.set(key, Buffer.alloc(bytes.length));
  await assert.rejects(run("--publish-blobs", relay), /blob inventory/);
  assert.deepEqual(readFileSync(inventory), original);
  corrupt = undefined;
  await run("--publish-blobs", relay);
  assert(readFileSync(inventory, "utf8").split("\n").includes(id));
  assert.deepEqual(bucket.get("/private/orbit/" + id), bytes);
});

test("only one publisher can update a seed inventory at a time", { timeout: 20000 }, async (t) => {
  const reading = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let holdNext = false;
  const { relay, objects, run } = await published(t, async () => {
    if (holdNext) {
      holdNext = false;
      reading.resolve();
      await release.promise;
    }
    return 200;
  });
  renameSync(objects + ".offline", objects);
  holdNext = true;
  const first = run("--publish-blobs", relay);
  try {
    // Hold the first process between PUT and verification. A second
    // publisher must fail promptly even if its local seed is identical.
    await Promise.race([reading.promise, first]);
    await assert.rejects(run("--publish-blobs", relay), /Another publisher/);
  } finally {
    release.resolve();
    await first;
  }
  await run("--publish-blobs", relay);
});
