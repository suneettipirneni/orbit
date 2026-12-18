import assert from "node:assert/strict";
import { linkSync, mkdirSync, readdirSync, readFileSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { digest } from "../pairing/format.ts";
import { devices } from "./media-fixture.ts";

test("a download after interrupted publication cannot overwrite the previous recording", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  const first = receiver.path("answer.mp3");
  writeFileSync(sender.path("answer.mp3"), "the original recording");
  await sender.step(false);
  assert.equal((await receiver.step(false)).cursor, 1);
  receiver.close();

  // Recreate a crash on an older build between hard_link and unlink.
  // Both names point to one inode. SQLite still says to install the
  // recording because the process never reached its final transaction.
  const journal = join(phone, "orbit-media");
  linkSync(first, join(journal, "publish.tmp"));
  {
    using db = new DatabaseSync(join(journal, "state.sqlite"));
    db.exec(`INSERT INTO install SELECT name,confirmed FROM files WHERE name='answer.mp3';
             UPDATE files SET local='',stamp=NULL WHERE name='answer.mp3'`);
  }
  const restarted = open(phone);
  const repaired = await restarted.step(false);
  assert.deepEqual(repaired.keys, ["media", "media:answer.mp3"]);
  assert.equal(repaired.interrupted, true);
  assert.deepEqual((await restarted.pending()).packets, []);
  assert.equal(readFileSync(first, "utf8"), "the original recording");

  writeFileSync(sender.path("question.mp3"), "a different recording");
  await sender.step(false);
  assert.equal((await restarted.step(false)).cursor, 2);
  assert.equal(readFileSync(restarted.path("question.mp3"), "utf8"), "a different recording");
  assert.equal(readFileSync(first, "utf8"), "the original recording");
  assert.deepEqual((await restarted.pending()).packets, []);
});

test("a damaged replacement leaves the live file intact and can resume after repair", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  const name = "chart.png";
  writeFileSync(sender.path(name), "original");
  await sender.step(false);
  await receiver.step(false);
  receiver.close();

  // SQLite accepted an install intent, but the object on disk lost
  // bytes before the installer could copy it. Repair only that object.
  const journal = join(phone, "orbit-media");
  const replacement = Buffer.from("replacement");
  const hash = digest(replacement);
  const object = join(journal, hash);
  writeFileSync(object, replacement.subarray(0, 3));
  {
    using db = new DatabaseSync(join(journal, "state.sqlite"));
    db.prepare("UPDATE files SET confirmed=? WHERE name=?").run(hash, name);
    db.prepare("INSERT INTO install VALUES(?,?)").run(name, hash);
  }
  // SQLite may create or retire its own journal files on open. Every
  // other directory entry should survive unchanged after failed staging.
  const objects = () =>
    readdirSync(journal)
      .filter((name) => !name.startsWith("state.sqlite"))
      .sort();
  const before = objects();
  const restarted = open(phone);
  await assert.rejects(restarted.pending(), /Damaged attachment copy/);
  assert.equal(readFileSync(restarted.path(name), "utf8"), "original");
  assert.deepEqual(objects(), before);

  writeFileSync(object, replacement);
  assert.deepEqual((await restarted.pending()).packets, []);
  assert.deepEqual(readFileSync(restarted.path(name)), replacement);
  // Subsequent edits must never reach the recovery object.
  writeFileSync(restarted.path(name), "later edit");
  assert.deepEqual(readFileSync(object), replacement);
});

test("a recovered recording wakes its card before any new network request", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const send = globalThis.fetch;
  let online = true;
  const requests = t.mock.method(globalThis, "fetch", (...args: Parameters<typeof fetch>) => {
    if (!online) throw Error("offline");
    return send(...args);
  });
  const receiver = open(phone);
  const name = "offline.mp3";
  writeFileSync(sender.path(name), "saved answer");
  await sender.step(false);

  // Block the working path after the private journal has room to save
  // the bytes. The receipt survives even though the rename cannot run.
  mkdirSync(receiver.path(name));
  await assert.rejects(receiver.step(false), /regular media file/);
  assert.equal((await receiver.status()).cursor, 1);
  rmdirSync(receiver.path(name));
  online = false;
  const before = requests.mock.callCount();
  const repaired = await receiver.step(true);
  assert.equal(requests.mock.callCount(), before);
  assert.equal(repaired.cursor, 1);
  assert.equal(repaired.changed, true);
  assert.deepEqual(repaired.keys, ["media", "media:" + name]);
  assert.equal(repaired.interrupted, true);
  assert.equal(repaired.more, true);
  assert.equal(readFileSync(receiver.path(name), "utf8"), "saved answer");
  online = true;
  const next = await receiver.step(false);
  assert.equal(next.changed, false);
  assert.equal(next.pending, 0);
});

test("a blocked install cannot hide another recovered file at the same cursor", async (t) => {
  const { mac, phone, open } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  for (const name of ["answer.mp3", "chart.png"]) {
    writeFileSync(sender.path(name), name);
    mkdirSync(receiver.path(name));
  }

  // Deliver both encrypted packets to the journal while neither path can
  // accept a file. Recovery needs only local bytes from here on.
  const { packets } = await sender.pending();
  assert.equal(packets.length, 2);
  for (const [index, packet] of packets.entries()) {
    await assert.rejects(receiver.apply(index + 1, packet), /regular media file/);
  }
  assert.equal((await receiver.status()).cursor, 2);

  rmdirSync(receiver.path("chart.png"));
  const picture = await receiver.step(false);
  assert.deepEqual(picture.keys, ["media", "media:chart.png"]);
  assert.equal(picture.interrupted, true);
  assert.equal(readFileSync(receiver.path("chart.png"), "utf8"), "chart.png");

  // No new progress means the scheduler must see the disk error and back off.
  await assert.rejects(receiver.step(false), /regular media file/);
  rmdirSync(receiver.path("answer.mp3"));
  const audio = await receiver.step(false);
  assert.deepEqual(audio.keys, ["media", "media:answer.mp3"]);
  assert.equal(audio.cursor, 2);
  assert.equal(readFileSync(receiver.path("answer.mp3"), "utf8"), "answer.mp3");
});
