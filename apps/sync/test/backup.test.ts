import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  renameSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { step, signal } from "./deck-fixture.ts";

const binary =
  process.env.ORBIT_SYNC_BINARY ??
  fileURLToPath(new URL("../target/debug/orbit-sync", import.meta.url));
const run = (...args: string[]) => promisify(execFile)(binary, args, { timeout: 10000 });

for (const restore of ["--restore", "--restore-packed"]) {
  test(
    restore + " retains the seed, attachments, decisions and exactly one accepted grade per turn",
    (t) => checkRestore(t, restore),
  );
}

async function checkRestore(t: TestContext, restore: string) {
  const { relay, mac, phone, config, configFor, owner, cleanup, connect } = fixture(t);
  const backup = join(relay, "..", "backup");
  const fresh = join(relay, "..", "restore");
  const original = await startRelay(cleanup, relay);
  config.url = owner.url = original.url;
  const media = (profile: string) => {
    const folder = join(profile, "collection.media");
    mkdirSync(folder, { recursive: true });
    const host = openOrbitMedia(folder, configFor(profile));
    cleanup.push(() => host.close());
    return host;
  };
  const seed = await publishSeed(mac, relay, config);
  const sender = media(mac);
  writeFileSync(join(mac, "collection.media", "quiz.mp3"), "sound");
  assert.equal((await sender.step(false)).cursor, 1);

  // The Mac's upload reaches the relay, but its reply is lost. The phone
  // answers that same turn differently, then answers an independent card.
  // The backup includes only the Mac's work. Both devices still have queues.
  const desktop = connect(mac);
  const offline = connect(phone);
  desktop.db.invoke("RenameDeck", { deckId: 1, newName: "Geography" });
  grade(desktop.db, "easy");
  assert.equal((await desktop.exchange(signal())).head, 2);
  grade(offline.db, "good");
  grade(offline.db, "easy");
  const saved = offline.pending();
  assert.equal(saved.packets.length, 2);
  assert(existsSync(join(relay, "stream.sqlite-wal")));
  const invite = credential();
  await manage(owner, { action: "invite", verifier: verifier(invite) });
  writeFileSync(join(relay, "unrelated.txt"), "not a relay file");
  const report = await run("--backup", relay, backup);
  assert.match(report.stdout, /stream.sqlite through position 2/);
  assert.match(report.stdout, /media.sqlite through position 1/);
  assert(!report.stdout.includes(config.key));
  assert(!report.stdout.includes(config.token));
  assert.deepEqual(readdirSync(backup).sort(), [
    "grants.sqlite",
    "media.sqlite",
    "objects",
    "orbit-backup-v1.sha256",
    "stream.sqlite",
  ]);
  assert.equal(statSync(backup).mode & 0o077, 0);
  assert.equal(statSync(join(backup, "grants.sqlite")).mode & 0o077, 0);
  await run("--verify", backup);
  await original.close();

  // Preserve the endpoint so each device retries with its original ID,
  // key and outbox. Starting the restored relay never resumes old devices
  // automatically. The operator can verify each ID before admitting it.
  const result = await run(restore, backup, fresh);
  if (restore === "--restore-packed") {
    assert.match(result.stdout, /Packed stream.sqlite through position 2/);
    assert.match(result.stdout, /Packed media.sqlite through position 1/);
  }
  await startRelay(cleanup, fresh, Number(new URL(config.url).port));
  assert.equal((await step(offline)).accessDenied, true);
  assert.deepEqual(offline.pending(), saved);
  const sessions = await manage(owner, { action: "list" });
  assert.equal(sessions.find((s) => s.id === verifier(invite).slice(0, 16))?.status, "revoked");
  for (const dir of [mac, phone]) {
    const id = verifier(configFor(dir).token).slice(0, 16);
    assert.equal(sessions.find((s) => s.id === id)?.status, "paused");
    await manage(owner, { action: "resume", id });
  }
  for (const peer of [desktop, offline, desktop]) await step(peer);
  for (const peer of [desktop, offline]) {
    assert.deepEqual(peer.status(), { cursor: 4, conflicts: 1, pending: 0 });
    assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [["Geography"]]);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY cid"), [[4], [4]]);
    assert.equal(peer.inspect(null).entries[0].id, saved.packets[0].id);
  }
  const receiver = media(phone);
  assert.equal((await receiver.step(false)).cursor, 1);
  assert.equal(readFileSync(join(phone, "collection.media", "quiz.mp3"), "utf8"), "sound");
  const manifest = await fetch(new URL("/v1/objects/" + seed.manifest, config.url), {
    headers: { Authorization: "Bearer " + config.token },
    signal: signal(),
  });
  assert.equal(manifest.status, 200);
  assert.deepEqual(
    Buffer.from(await manifest.arrayBuffer()),
    readFileSync(join(relay, "objects", seed.manifest)),
  );
  await run("--verify", backup);

  // Folder membership is part of the checksum. Losing a whole object
  // is as dangerous as losing bytes inside an object that still exists.
  const object = join(backup, "objects", seed.manifest);
  const missing = join(relay, "..", "detached");
  renameSync(object, missing);
  await assert.rejects(run("--verify", backup), /damaged/);
  renameSync(missing, object);
  const bytes = readFileSync(object);
  bytes[0] ^= 1;
  writeFileSync(object, bytes);
  await assert.rejects(run("--verify", backup), /Damaged seed object/);
}

test("a damaged backup cannot publish a server, overwrite a relay or silently restore access", async (t) => {
  const { relay, config, owner, phoneConfig, startRelay: serve, cleanup } = fixture(t);
  owner.url = config.url = (await serve()).url;
  const backup = join(relay, "..", "copy");
  const restored = join(relay, "..", "recovered");
  const id = verifier(phoneConfig.token).slice(0, 16);
  await manage(owner, { action: "revoke", id });
  await run("--backup", relay, backup);
  await assert.rejects(run("--backup", relay, backup));
  await assert.rejects(run("--backup", relay, join(relay, "nested")));
  await assert.rejects(run("--restore", backup, relay));
  await assert.rejects(run(backup));
  await run("--restore", backup, restored);
  const trial = await startRelay(cleanup, restored);
  await assert.rejects(manage({ ...owner, url: trial.url }, { action: "resume", id }), /409/);

  const copy = join(backup, "stream.sqlite");
  const damaged = readFileSync(copy);
  damaged[damaged.length - 1] ^= 1;
  writeFileSync(copy, damaged);
  await assert.rejects(run("--verify", backup), /damaged/);
  const incomplete = join(relay, "..", "incomplete");
  await assert.rejects(run("--restore", backup, incomplete), /damaged/);
  const packed = incomplete + "-packed";
  await assert.rejects(run("--restore-packed", backup, packed), /damaged/);
  assert(!existsSync(join(packed, "access.sqlite")));
  assert(!existsSync(join(incomplete, "access.sqlite")));
  await assert.rejects(run(incomplete));

  // A symlink must not smuggle an unrelated private file into a backup.
  mkdirSync(join(relay, "objects"));
  symlinkSync(join(relay, "..", "owner.json"), join(relay, "objects", "0".repeat(64)));
  const failed = join(relay, "..", "failed");
  await assert.rejects(run("--backup", relay, failed), /seed object/);
  assert(!existsSync(join(failed, "orbit-backup-v1.sha256")));
  await assert.rejects(run("--verify", failed));
});

test("a device ahead of a restored backup cannot upload a dependent edit or lose its local queue", async (t) => {
  const { relay, config, phoneConfig, owner, phone, connect, cleanup } = fixture(t);
  const before = join(relay, "..", "before");
  const after = join(relay, "..", "after");
  const original = await startRelay(cleanup, relay);
  owner.url = config.url = original.url;
  const peer = connect(phone);
  await run("--backup", relay, before);
  grade(peer.db, "good");
  assert.equal((await step(peer)).cursor, 1);
  grade(peer.db, "easy");
  const waiting = peer.pending();
  await run("--backup", relay, after);
  await original.close();

  // Both copies are internally valid. Only the later copy includes
  // the first grade the phone has already seen in the server log.
  const recover = async (from: string) => {
    const to = from + "-restored";
    await run("--restore", from, to);
    const host = await startRelay(cleanup, to, Number(new URL(config.url).port));
    await manage(owner, { action: "resume", id: verifier(phoneConfig.token).slice(0, 16) });
    return host;
  };
  const early = await recover(before);
  assert.equal((await step(peer)).historyMismatch, true);
  assert.deepEqual(peer.pending(), waiting);
  await early.close();
  await recover(after);
  const progress = await step(peer);
  assert.equal(progress.cursor, 2);
  assert.equal(progress.pending, 0);
  assert.equal(progress.historyMismatch, undefined);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY cid"), [[3], [4]]);
});

test("invalid media history prevents publication even after the collection was packed", async (t) => {
  const { relay, startRelay: serve } = fixture(t);
  const live = await serve();
  await live.close();
  // Damage the source before taking a backup. The seal will correctly
  // describe the copied bytes, but devices cannot trust this history.
  const media = new DatabaseSync(join(relay, "media.sqlite"));
  try {
    media.exec("UPDATE checkpoints SET digest=randomblob(32) WHERE cursor=0");
  } finally {
    media.close();
  }
  const archive = join(relay, "..", "archive");
  const target = join(relay, "..", "partial");
  await run("--backup", relay, archive);
  await run("--verify", archive);
  await assert.rejects(run("--restore-packed", archive, target), /Cannot pack media.sqlite/);
  assert(!existsSync(join(target, "access.sqlite")));
  await assert.rejects(run(target));
  await run("--verify", archive);
});
