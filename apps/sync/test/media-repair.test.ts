import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { digest } from "../pairing/format.ts";
import { devices } from "./media-fixture.ts";

const chunk = 120 * 1024;

for (const damage of ["missing", "truncated", "pre-upgrade"] as const) {
  test(`an unfinished ${damage} attachment heals across two restarts without rewinding the journal`, async (t) => {
    const { mac, phone, open } = await devices(t);
    const sender = open(mac);
    const receiver = open(phone);
    const name = "recording.mp3";
    // Use different bytes per chunk so a duplicated prefix could not
    // accidentally pass the final comparison. Stop at the relay head
    // with two pieces still offline on the sender.
    const contents = Buffer.concat([1, 2, 3, 4].map((n) => Buffer.alloc(chunk, n)));
    writeFileSync(sender.path(name), contents);
    for (let i = 1; i <= 2; i++) {
      assert.equal((await sender.step(false)).cursor, i);
      assert.equal((await receiver.step(false)).cursor, i);
    }
    const saved = await receiver.pending();
    receiver.close();
    const dir = join(phone, "orbit-media");
    const part = readdirSync(dir).find((n) => n.endsWith(".part"));
    assert(part);
    const path = join(dir, part);
    if (damage === "truncated") truncateSync(path, chunk + 17);
    else unlinkSync(path);
    if (damage === "pre-upgrade") {
      // A previous release saved packet receipts but no byte offsets.
      using db = new DatabaseSync(join(dir, "state.sqlite"));
      db.exec("DROP TABLE partial_seek; DROP TABLE repair_scan");
    }
    const first = open(phone);
    const page = await first.step(false);
    assert.equal(page.cursor, 2);
    assert.equal(page.changed, false);
    assert.equal(page.receiving, 1);
    assert.equal(page.more, true);
    assert.deepEqual(await first.pending(), saved);
    assert.equal(statSync(path).size, damage === "truncated" ? 2 * chunk : chunk);
    assert(!existsSync(first.path(name)));
    first.close();

    const resumed = open(phone);
    if (damage !== "truncated") {
      const second = await resumed.step(false);
      assert.equal(second.cursor, 2);
      assert.deepEqual(await resumed.pending(), saved);
    }
    assert.deepEqual(readFileSync(path), contents.subarray(0, 2 * chunk));
    assert.equal((await resumed.step(false)).more, false);
    assert(!existsSync(resumed.path(name)));
    for (let i = 3; i <= 4; i++) {
      await sender.step(false);
      const result = await resumed.step(false);
      assert.equal(result.cursor, i);
      assert.deepEqual(result.keys, i === 4 ? ["media", "media:" + name] : []);
    }
    assert.deepEqual(readFileSync(resumed.path(name)), contents);
    assert.deepEqual(await resumed.status(), { cursor: 4, receiving: 0, conflicts: 0, pending: 0 });
    resumed.close();
    using db = new DatabaseSync(join(dir, "state.sqlite"), { readOnly: true });
    assert.deepEqual(db.prepare("SELECT * FROM partial_seek").all(), []);
    assert.deepEqual(db.prepare("SELECT * FROM repair_scan").all(), []);
  });
}

test("a matching public receipt cannot authorize damaged bytes during repair", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  writeFileSync(sender.path("lecture.mp3"), Buffer.alloc(2 * chunk, 7));
  const [packet] = (await sender.pending()).packets;
  await sender.step(false);
  await receiver.step(false);
  const folder = join(phone, "orbit-media");
  const part = readdirSync(folder).find((name) => name.endsWith(".part"));
  assert(part);
  const path = join(folder, part);
  unlinkSync(path);
  const bytes = Buffer.from(packet.body, "hex");
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(
    receiver.apply(1, { id: packet.id, body: bytes.toString("hex") }),
    /authentication/,
  );
  assert(!existsSync(path));
  assert.equal((await receiver.status()).cursor, 1);
  await receiver.step(false);
  assert.deepEqual(readFileSync(path), Buffer.alloc(chunk, 7));
});

test("a full-length corrupt prefix is fetched again without replacing the live recording early", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  const name = "answer.mp3";
  writeFileSync(sender.path(name), "old answer");
  await sender.step(false);
  await receiver.step(false);

  const replacement = Buffer.concat([Buffer.alloc(chunk, 1), Buffer.alloc(chunk, 2)]);
  writeFileSync(sender.path(name), replacement);
  await sender.step(false);
  assert.equal((await receiver.step(false)).cursor, 2);
  receiver.close();

  // A restored prefix can have exactly the expected length. Only the
  // whole-file digest, checked on the final packet, exposes this damage.
  const dir = join(phone, "orbit-media");
  const part = readdirSync(dir).find((file) => file.endsWith(".part"));
  assert(part);
  writeFileSync(join(dir, part), Buffer.alloc(chunk, 9));
  await sender.step(false);
  const damaged = open(phone);
  await assert.rejects(damaged.step(false), /Media checksum mismatch/);
  assert.equal((await damaged.status()).cursor, 2);
  assert.equal(readFileSync(damaged.path(name), "utf8"), "old answer");
  damaged.close();

  const resumed = open(phone);
  const repair = await resumed.step(false);
  assert.equal(repair.cursor, 2);
  assert.equal(repair.changed, false);
  assert.equal(readFileSync(resumed.path(name), "utf8"), "old answer");
  const installed = await resumed.step(false);
  assert.equal(installed.cursor, 3);
  assert.deepEqual(installed.keys, ["media", "media:" + name]);
  assert.deepEqual(readFileSync(resumed.path(name)), replacement);
  assert.deepEqual((await resumed.pending()).packets, []);
});

test("resuming a hard-linked prefix keeps the archived recording independent", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  const prefix = Buffer.alloc(chunk, 7);
  const complete = Buffer.concat([prefix, Buffer.alloc(chunk, 8)]);
  writeFileSync(sender.path("sample.mp3"), prefix);
  await sender.step(false);
  await receiver.step(false);
  writeFileSync(sender.path("song.mp3"), complete);
  await sender.step(false);
  await receiver.step(false);
  receiver.close();

  // A restore deduplicated two identical files. Both have the right
  // length and checksum, but only the download may grow on the next step.
  const folder = join(phone, "orbit-media");
  const part = readdirSync(folder).find((file) => file.endsWith(".part"));
  assert(part);
  const saved = join(folder, digest(prefix));
  unlinkSync(join(folder, part));
  linkSync(saved, join(folder, part));

  await sender.step(false);
  const resumed = open(phone);
  await resumed.step(false);
  assert.deepEqual(readFileSync(resumed.path("song.mp3")), complete);
  assert.equal(statSync(saved).size, prefix.length);
  assert.deepEqual(readFileSync(saved), prefix);
});

for (const [chunks, restore] of [
  [1, symlinkSync],
  [2, symlinkSync],
  [2, linkSync],
  [2, copyFileSync],
] as const) {
  test(`restart after ${restore.name} reuses only an independent archive (chunks=${chunks})`, async (t) => {
    const { mac, phone, open } = await devices(t);
    const sender = open(mac);
    const name = "recording.mp3";
    const recording = Buffer.alloc(chunk * chunks, 5);
    writeFileSync(sender.path(name), recording);
    await sender.step(false);
    const folder = join(phone, "orbit-media");
    const receiver = open(phone);
    await receiver.status();
    if (chunks === 2) {
      await receiver.step(false);
      await sender.step(false);
      const part = readdirSync(folder).find((file) => file.endsWith(".part"));
      assert(part);
      unlinkSync(join(folder, part));
    }
    receiver.close();

    // All three paths have identical bytes. A genuine copy means the
    // rename survived a crash and only the final receipt needs replay.
    // Linked paths must be rebuilt before accepting that receipt.
    const object = join(folder, digest(recording));
    const other = join(phone, "independent.mp3");
    writeFileSync(other, recording);
    restore(other, object);
    const resumed = open(phone);
    if (chunks === 2 && restore !== copyFileSync) {
      const repair = await resumed.step(false);
      assert.equal(repair.cursor, 1);
      assert.equal(repair.changed, false);
    }
    assert.equal((await resumed.step(false)).cursor, chunks);
    assert(lstatSync(object).isFile());
    assert.deepEqual(readFileSync(resumed.path(name)), recording);
    assert.deepEqual(readFileSync(other), recording);
    writeFileSync(other, "unrelated change");
    assert.deepEqual(readFileSync(object), recording);
  });
}
