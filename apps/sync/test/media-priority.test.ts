import assert from "node:assert/strict";
import { existsSync, linkSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openMediaJournal } from "../../../packages/anki-core/src/index.ts";
import { digest } from "../pairing/format.ts";
import { devices } from "./media-fixture.ts";

test("a review jumps a staged upload backlog without reordering a file's chunks", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac),
    receiver = open(phone);
  writeFileSync(sender.path("large.bin"), Buffer.alloc(720000, 42));
  await sender.pending();
  const bytes = Buffer.alloc(205000, 8);
  writeFileSync(sender.path("sound.mp3"), bytes);
  await sender.pending();
  sender.prioritize(["[sound:sound.mp3]"]);
  for (let i = 0; i < 2; i++) {
    await sender.step(false);
    await receiver.step(false);
  }
  assert.deepEqual(readFileSync(receiver.path("sound.mp3")), bytes);
  assert.equal((await receiver.status()).receiving, 0);
  assert.equal((await sender.status()).pending, 6);
  for (let i = 0; i < 6; i++) {
    await sender.step(false);
    await receiver.step(false);
  }
  assert.equal((await sender.status()).pending, 0);
  assert.equal(readFileSync(receiver.path("large.bin")).length, 720000);
});

test("a missing review image loads before its cursor and stays visible through replay and restart", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const name = "Mercury & Venus.png";
  const bytes = Buffer.alloc(282000, 21);
  writeFileSync(sender.path("background.bin"), Buffer.alloc(500000, 42));
  for (let i = 0; i < 5; i++) await sender.step(false);
  writeFileSync(sender.path(name), "older");
  await sender.step(false);
  unlinkSync(sender.path(name));
  await sender.step(false);
  writeFileSync(sender.path(name), bytes);
  for (let i = 0; i < 3; i++) await sender.step(false);
  const receiver = open(phone);
  receiver.prioritize(['<img src="Mercury%20&amp;%20Venus.png?size=2#review">']);
  const first = await receiver.step(false);
  assert.equal(first.cursor, 1);
  assert(first.more);
  assert.deepEqual(first.keys, ["media", "media:" + name]);
  assert.deepEqual(readFileSync(receiver.path(name)), bytes);
  receiver.close();
  const resumed = open(phone);
  let cursor = 1;
  while (cursor < 10) {
    const page = await resumed.step(false);
    assert(page.cursor > cursor);
    cursor = page.cursor;
    assert.equal(page.pending, 0);
    assert.deepEqual(readFileSync(resumed.path(name)), bytes);
  }
  assert.equal(cursor, 10);
  assert.equal((await resumed.status()).conflicts, 0);
});

test("a review preview cannot truncate a saved copy through an old scratch path", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  writeFileSync(sender.path("background.bin"), Buffer.alloc(2 * 120 * 1024));
  await sender.step(false);
  await sender.step(false);
  writeFileSync(sender.path("turn.mp3"), "current recording");
  await sender.step(false);

  const receiver = open(phone);
  await receiver.status();
  const journal = join(phone, "orbit-media");
  const original = Buffer.from("previous recording");
  const saved = join(journal, digest(original));
  writeFileSync(saved, original);
  linkSync(saved, join(journal, "preview.tmp"));
  receiver.prioritize(["[sound:turn.mp3]"]);
  assert.equal((await receiver.step(false)).cursor, 1);
  assert.equal(readFileSync(receiver.path("turn.mp3"), "utf8"), "current recording");
  assert.deepEqual(readFileSync(saved), original);
});

test("an untrusted early read cannot publish another card, corrupted bytes or a partial asset", async (t) => {
  const { mac, phone, open, config } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  const file = "review.png";
  const review = ['<img src="review.png">'];
  const rpc = openMediaJournal(join(phone, "collection.media"), config.key);
  writeFileSync(sender.path(file), Buffer.alloc(160000, 57));
  const first = (await sender.pending()).packets[0];
  await sender.step(false);
  const last = (await sender.pending()).packets[0];
  const entries = [
    { cursor: 10, ...first },
    { cursor: 11, ...last },
  ];
  const input = { head: 11, entries, review };
  await assert.rejects(
    rpc("preview", { ...input, review: ['<img src="elsewhere.png">'] }),
    /Unrequested/,
  );
  await assert.rejects(rpc("preview", { ...input, entries: entries.slice(0, 1) }), /Incomplete/);
  await assert.rejects(rpc("preview", { ...input, entries: entries.slice(1) }), /offset/);
  const bad = Buffer.from(first.body, "hex");
  bad[0] ^= 1;
  await assert.rejects(
    rpc("preview", {
      ...input,
      entries: [{ ...entries[0], body: bad.toString("hex") }, entries[1]],
    }),
    /authentication/,
  );
  assert(!existsSync(receiver.path(file)));
  // A local save raced the request. An early response must leave it in place.
  writeFileSync(receiver.path(file), "my local copy");
  assert.deepEqual(await rpc("preview", input), { changed: [] });
  assert.equal(readFileSync(receiver.path(file), "utf8"), "my local copy");
  assert.deepEqual(await receiver.status(), { cursor: 0, pending: 0, conflicts: 0, receiving: 0 });
});

test("a late edit to an early copy survives replay and converges without a conflict", async (t) => {
  const { mac, phone, open } = await devices(t);
  const a = open(mac),
    b = open(phone);
  writeFileSync(a.path("other.bin"), Buffer.alloc(500000, 21));
  for (let i = 0; i < 5; i++) await a.step(false);
  writeFileSync(a.path("due.png"), "original");
  await a.step(false);
  b.prioritize(['<img src="due.png">']);
  const first = await b.step(false);
  assert.equal(first.cursor, 1);
  assert.equal(readFileSync(b.path("due.png"), "utf8"), "original");
  writeFileSync(b.path("due.png"), "edited");
  for (let i = 0; i < 10 && (await b.status()).cursor < 7; i++) {
    await b.step(false);
    assert.equal(readFileSync(b.path("due.png"), "utf8"), "edited");
  }
  await a.step(false);
  assert.equal(readFileSync(a.path("due.png"), "utf8"), "edited");
  assert.deepEqual(await a.status(), { cursor: 7, pending: 0, receiving: 0, conflicts: 0 });
  assert.deepEqual(await b.status(), await a.status());
});

test("large imports yield between staging batches and prioritize the next review", async (t) => {
  const { mac, phone, open } = await devices(t);
  const a = open(mac),
    b = open(phone);
  for (let i = 0; i < 145; i++) writeFileSync(a.path("archive-" + i), "file " + i);
  const initial = await a.step(false);
  assert.equal(initial.cursor, 64);
  assert.equal(initial.pending, 0);
  assert(initial.more);
  writeFileSync(a.path("due.mp3"), "audio");
  a.prioritize(["[sound:due.mp3]"]);
  assert.equal((await a.step(false)).cursor, 65);
  for (let i = 0; i < 8 && (await a.status()).cursor < 146; i++) await a.step(false);
  await b.step(false);
  assert(!existsSync(b.path("due.mp3")));
  await b.step(false);
  assert.equal(readFileSync(b.path("due.mp3"), "utf8"), "audio");
  await b.step(false);
  assert.deepEqual(await a.status(), await b.status());
  assert.equal((await b.status()).cursor, 146);
});
