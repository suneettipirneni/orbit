import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openOwner } from "../../../packages/collection/src/native/owner.ts";
import { fixture, grade } from "./fixture.ts";

test("opening an incomplete profile never replaces a queued grade or infers a mass deletion", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const databasePath = join(mac, "collection.anki2");
  const media = join(mac, "collection.media");
  const open = () =>
    openOwner({ databasePath, profile: "Recovery" }, true, () => {}, queueMicrotask);
  const first = open();
  try {
    assert(first.orbit);
    writeFileSync(join(media, "call.mp3"), "birdsong");
    assert.equal((await first.orbit.media.step(false)).cursor, 1);
  } finally {
    await first.close(false);
  }

  const author = connect(mac);
  grade(author.db, "good");
  const before = author.pending();
  author.db.close();

  // "create" is intentional. Even the first-launch path must leave room
  // for the original files when it finds an existing link or journal.
  const saved = join(mac, "saved");
  renameSync(databasePath, saved);
  assert.throws(open, /database is missing/);
  assert(!existsSync(databasePath));
  renameSync(saved, databasePath);
  renameSync(media, saved);
  assert.throws(open, /collection.media/);
  assert(!existsSync(media));
  renameSync(saved, media);

  const link = join(mac, "orbit-sync.json");
  renameSync(link, saved);
  assert.throws(open, /orbit-sync.json/);
  renameSync(saved, link);

  const restored = connect(mac);
  assert.deepEqual(restored.pending(), before);
  assert.equal((await restored.step(false, AbortSignal.timeout(5000))).pending, 0);
  restored.db.close();
  const peer = connect(phone);
  await peer.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
  const reopened = open();
  try {
    assert(reopened.orbit);
    assert.equal((await reopened.orbit.media.step(false)).cursor, 1);
    assert.equal(readFileSync(join(media, "call.mp3"), "utf8"), "birdsong");
  } finally {
    await reopened.close(false);
  }
});
