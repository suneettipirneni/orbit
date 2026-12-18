import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { diagnose } from "../diagnose.ts";
import { devices } from "./media-fixture.ts";

// Only the journal remembers both unsent versions. Reconstructing a
// fresh queue from the working directory would keep the last file and
// silently discard the first version and its original operation ID.
test("a missing media journal stops upload until the original queue returns", async (t) => {
  const { mac, phone, open } = await devices(t);
  assert.equal(diagnose(mac).media, null);
  const sender = open(mac);
  writeFileSync(sender.path("voice.mp3"), "first");
  await sender.pending();
  // Publish via rename. This changes the directory stamp, so the
  // scanner can see the replacement without waiting for its idle pass.
  writeFileSync(sender.path(".recording"), "second");
  renameSync(sender.path(".recording"), sender.path("voice.mp3"));
  const before = await sender.pending();
  assert.equal(before.packets.length, 2);
  sender.close();
  const path = join(mac, "orbit-media", "state.sqlite");
  renameSync(path, path + ".saved");
  assert.throws(() => diagnose(mac), /Incomplete attachment journal/);
  const restored = open(mac);
  await assert.rejects(restored.step(false), /Incomplete attachment journal/);
  assert(!existsSync(path));
  renameSync(path + ".saved", path);
  assert.equal(diagnose(mac).media?.pending, 2);
  assert.deepEqual(await restored.pending(), before);
  assert.equal((await restored.step(false)).pending, 0);
  const peer = open(phone);
  assert.equal((await peer.step(false)).cursor, 2);
  assert.equal(readFileSync(peer.path("voice.mp3"), "utf8"), "second");
});

for (const change of [
  "DROP TABLE outbox",
  "DROP TABLE stream",
  "DELETE FROM stream",
  "UPDATE stream SET cursor=0",
  "DELETE FROM received",
]) {
  test("never initialize missing journal state after " + change, async (t) => {
    const { mac, open } = await devices(t);
    const sender = open(mac);
    writeFileSync(sender.path("first.png"), "sent");
    assert.equal((await sender.step(false)).cursor, 1);
    writeFileSync(sender.path("second.png"), "pending");
    assert.equal((await sender.pending()).packets.length, 1);
    sender.close();
    const path = join(mac, "orbit-media", "state.sqlite");
    {
      using db = new DatabaseSync(path);
      db.exec(change);
    }
    // A database from an earlier version has no external marker.
    // Its surviving tables still distinguish it from a fresh pairing.
    unlinkSync(join(mac, "orbit-media", "journal.initialized"));
    const retry = open(mac);
    await assert.rejects(retry.status(), /Incomplete attachment journal/);
    await assert.rejects(retry.pending(), /Incomplete attachment journal/);
    using db = new DatabaseSync(path, { readOnly: true });
    if (change.startsWith("DROP TABLE")) {
      const name = change.split(" ")[2];
      assert.equal(db.prepare("SELECT 1 FROM sqlite_schema WHERE name=?").get(name), undefined);
    }
    if (change !== "DROP TABLE outbox")
      assert.equal(db.prepare("SELECT count(*) AS n FROM outbox").get()?.n, 1);
  });
}

test("a failed initial seed leaves no partly initialized journal and can be retried", async (t) => {
  const { mac, open } = await devices(t);
  const folder = join(mac, "orbit-media");
  mkdirSync(folder, { recursive: true });
  const seed = join(folder, "seed.json");
  writeFileSync(
    seed,
    JSON.stringify([
      { name: "a", sha256: "f".repeat(64) },
      { name: "b", sha256: "bad" },
    ]),
  );
  const media = open(mac);
  await assert.rejects(media.status(), /Invalid seed digest/);
  assert(!existsSync(join(folder, "journal.initialized")));
  {
    using db = new DatabaseSync(join(folder, "state.sqlite"), { readOnly: true });
    assert.equal(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").get(), undefined);
  }
  writeFileSync(seed, "[]");
  assert.equal((await media.status()).pending, 0);
  assert(existsSync(join(folder, "journal.initialized")));
});
