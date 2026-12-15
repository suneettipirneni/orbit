import assert from "node:assert/strict";
import { existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { recoverLink } from "../recover-link.ts";
import { joinReplica } from "../join.ts";
import { fixture, grade } from "./fixture.ts";

test("a replacement grant resumes pending grades, lost replies and deferred media without replacing the database", async (t) => {
  const { mac, relay, config, owner, startRelay, connect } = fixture(t);
  owner.url = config.url = (await startRelay()).url;
  const audio = Buffer.alloc(2100000, 42);
  writeFileSync(join(mac, "collection.media", "study.mp3"), audio);
  const seed = await publishSeed(mac, relay, { ...config, token: credential() });
  async function issue() {
    const token = credential();
    await manage(owner, { action: "invite", verifier: verifier(token) });
    return { ...seed, token };
  }
  const target = join(relay, "..", "desktop");
  assert.equal(await joinReplica(await issue(), target), 1);
  const link = join(target, "orbit-sync.json");
  const dbPath = join(target, "collection.anki2");
  const read = () => JSON.parse(readFileSync(link, "utf8"));
  const old = read();
  let pending;
  {
    using db = openCollection(dbPath);
    const client = replica(db, old);
    grade(db, "good");
    await client.exchange(AbortSignal.timeout(5000));
    grade(db, "easy");
    pending = client.pending();
    assert.equal(pending.packets.length, 2);
  }
  const original = readFileSync(dbPath);
  await manage(owner, { action: "revoke", id: verifier(old.token).slice(0, 16) });
  const invite = await issue();
  await assert.rejects(recoverLink(invite, target), /already has a link/);
  unlinkSync(link);
  // Lose the manifest after the server accepts the new credential.
  // A retry must reuse the claim and must never re-install the seed.
  const manifest = join(relay, "objects", seed.manifest);
  renameSync(manifest, manifest + ".saved");
  await assert.rejects(recoverLink(invite, target), /Snapshot download failed/);
  assert(!existsSync(link));
  renameSync(manifest + ".saved", manifest);
  await recoverLink(invite, target);
  assert.deepEqual(readFileSync(dbPath), original);
  assert.equal(statSync(link).mode & 0o077, 0);
  assert.notEqual(read().token, old.token);
  assert.notEqual(read().token, config.token);
  {
    using db = openCollection(dbPath);
    const client = replica(db, read());
    assert.deepEqual(client.pending(), pending);
    assert.equal((await client.step(false, AbortSignal.timeout(5000))).pending, 0);
  }
  const peer = connect(mac);
  await peer.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY id"), [[3], [4]]);
  const media = openOrbitMedia(join(target, "collection.media"), read());
  try {
    for (let n = 0; n < 5 && (await media.status()).seedRemaining; n++) await media.step(false);
    assert.deepEqual(readFileSync(join(target, "collection.media", "study.mp3")), audio);
  } finally {
    await media.close();
  }
});

test("recovery refuses a legacy grant and a valid invitation for another collection", async (t) => {
  const { mac, relay, owner, config, startRelay } = fixture(t);
  owner.url = config.url = (await startRelay()).url;
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", verifier: verifier(invite.token) });
  const other = fixture(t);
  await publishSeed(other.mac, other.relay, other.config);
  const link = join(other.mac, "orbit-sync.json");
  unlinkSync(link);
  await assert.rejects(recoverLink({ ...invite, version: 1 }, other.mac), /single-use/);
  await assert.rejects(recoverLink(invite, other.mac), /different collection/);
  assert(!existsSync(link));
});

test("a missing journal stops recovery before claiming a grant and restoring it preserves pending media", async (t) => {
  const { mac, relay, owner, config, startRelay } = fixture(t);
  owner.url = config.url = (await startRelay()).url;
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", verifier: verifier(invite.token) });
  const folder = join(mac, "collection.media");
  const media = openOrbitMedia(folder, config);
  writeFileSync(join(folder, "image.jpg"), "private");
  const before = await media.pending();
  assert(before.packets.length > 0);
  await media.close();
  const journal = join(mac, "orbit-media", "state.sqlite");
  const link = join(mac, "orbit-sync.json");
  unlinkSync(link);
  renameSync(journal, journal + ".saved");
  await assert.rejects(recoverLink(invite, mac), /original attachment journal/);
  assert(!existsSync(link));
  renameSync(journal + ".saved", journal);
  await recoverLink(invite, mac);
  const restored = openOrbitMedia(folder, JSON.parse(readFileSync(link, "utf8")));
  try {
    assert.deepEqual(await restored.pending(), before);
    assert.equal((await restored.step(false)).pending, 0);
  } finally {
    await restored.close();
  }
});
