import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { step } from "./deck-fixture.ts";

test("a bad storage limit fails startup instead of silently allowing growth", async (t) => {
  const { relay, cleanup } = fixture(t);
  await assert.rejects(startRelay(cleanup, relay, 0, { collection: 0 }), /failed to start/);
  await assert.rejects(startRelay(cleanup, relay, 0, { media: -1 }), /failed to start/);
  // The failed attempts must leave the same directory usable.
  await startRelay(cleanup, relay);
});

test("a full collection rolls back the entire batch and keeps the original IDs across restart", async (t) => {
  const { relay, cleanup, config, connect, mac, phone } = fixture(t);
  // One byte asks SQLite to prevent any growth above the existing schema.
  // A tiny edit can still fit in an allocated page. Add a large note to
  // force a real allocation failure after the first grade in this batch.
  const limited = await startRelay(cleanup, relay, 0, { collection: 1 });
  config.url = limited.url;
  const author = connect(mac);
  const reader = connect(phone);
  grade(author.db, "easy");
  const [[nid]] = author.db.query("SELECT min(id) FROM notes");
  const note = author.db.invoke<{ fields: string[] }>("GetNote", { nid });
  const body = randomBytes(24000).toString("hex");
  note.fields[1] = body;
  author.db.invoke("UpdateNotes", { notes: [note] });
  const before = author.pending();
  assert.equal(before.packets.length, 2);
  const failed = await step(author);
  assert.equal(failed.serverStorageFull, true);
  assert.equal(failed.more, false);
  assert.equal(failed.changed, false);
  assert.deepEqual(author.pending(), before);
  assert.equal((await step(reader)).cursor, 0);
  assert.deepEqual(reader.db.query("SELECT ease FROM revlog"), []);
  grade(author.db, "good");
  const saved = author.pending();
  author.db.close();
  await limited.close();
  await startRelay(cleanup, relay, Number(new URL(config.url).port), { collection: 1024 * 1024 });
  const restored = connect(mac);
  assert.deepEqual(restored.pending(), saved);
  assert.equal((await step(restored)).pending, 0);
  assert.equal((await step(reader)).cursor, 3);
  for (const peer of [restored, reader]) {
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY cid"), [[4], [3]]);
    assert.equal(peer.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1], body);
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
  }
});

test("a media limit stops the recording while grades still reach the phone", async (t) => {
  const { relay, cleanup, config, configFor, connect, mac, phone } = fixture(t);
  const limited = await startRelay(cleanup, relay, 0, { media: 1 });
  config.url = limited.url;
  const open = (dir: string) => {
    const folder = join(dir, "collection.media");
    mkdirSync(folder, { recursive: true });
    const media = openOrbitMedia(folder, configFor(dir));
    cleanup.push(() => media.close());
    return media;
  };
  const a = connect(mac);
  const b = connect(phone);
  const sender = open(mac);
  const bytes = randomBytes(40000);
  writeFileSync(join(mac, "collection.media", "voice.mp3"), bytes);
  const before = await sender.pending();
  const paused = await sender.step(false);
  assert.equal(paused.serverStorageFull, true);
  assert.equal(paused.cursor, 0);
  assert.deepEqual(await sender.pending(), before);
  grade(a.db, "easy");
  assert.equal((await step(a)).pending, 0);
  assert.equal((await step(b)).cursor, 1);
  assert.deepEqual(b.db.query("SELECT ease FROM revlog"), [[4]]);
  await limited.close();
  await startRelay(cleanup, relay, Number(new URL(config.url).port));
  assert.equal((await sender.step(false)).pending, 0);
  assert.equal((await open(phone).step(false)).cursor, 1);
  assert.deepEqual(readFileSync(join(phone, "collection.media", "voice.mp3")), bytes);
});
