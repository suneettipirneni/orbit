import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { withClosedReplica } from "@orbit/collection/native/replica";
import { openCollection } from "@orbit/anki-core";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { joinReplica } from "../join.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { rotate } from "../rotate.ts";
import { inspectService, setServicePaused } from "../service.ts";
import { fixture, grade, startRelay } from "./fixture.ts";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const signal = () => AbortSignal.timeout(5000);

async function source(t: TestContext) {
  const group = fixture(t);
  const { mac, owner, relay, config, phoneConfig } = group;
  const root = dirname(relay);
  owner.url = config.url = (await group.startRelay()).url;
  const { manifest, secret } = await publishSeed(mac, relay, { ...config, token: credential() });
  owner.seed = { manifest, secret };
  writeFileSync(join(root, "owner.json"), JSON.stringify(owner));
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  await manage(owner, { action: "revoke", id: verifier(phoneConfig.token).slice(0, 16) });
  const folder = join(mac, "collection.media");
  writeFileSync(join(folder, "sun.jpg"), "sunlight");
  const media = openOrbitMedia(folder, config);
  try {
    assert.equal((await media.step(false)).cursor, 1);
  } finally {
    await media.close();
  }
  const next = join(root, "..", "next");
  const prepare = () => rotate(root, next, "https://next.example.org/v1/changes");
  return { ...group, root, next, prepare };
}

test("rotate confirmed grades, portable sets and attachments into an independent enrollment", async (t) => {
  const { connect, mac, config, phoneConfig, owner, cleanup, prepare, next } = await source(t);
  const peer = connect(mac);
  grade(peer.db, "good");
  const shelf = studySetStore(peer.db, mac, "paired");
  const [[card]] = peer.db.query("SELECT id FROM cards ORDER BY id");
  shelf.routes.editStudySet({
    action: "create",
    collectionId: "paired",
    name: "Revision",
    ids: [Number(card)],
  });
  shelf.close();
  await peer.step(false, signal());
  assert.equal(peer.pending().packets.length, 0);
  peer.db.close();
  await assert.rejects(prepare(), /Pause the relay/);
  await setServicePaused(owner, true, 0);
  const original = readFileSync(join(mac, "collection.anki2"));
  const rotated = await prepare();
  assert.deepEqual(readFileSync(join(mac, "collection.anki2")), original);
  assert((await inspectService(owner)).paused);
  const current = read(join(rotated.mac, "orbit-sync.json"));
  const invite = read(rotated.invitation);
  assert.notEqual(current.key, config.key);
  assert.notEqual(current.token, config.token);
  assert.notEqual(invite.secret, owner.seed?.secret);
  assert.notEqual(read(join(next, "owner.json")).token, owner.token);
  const host = await startRelay(cleanup, rotated.relay);
  await assert.rejects(manage({ ...owner, url: host.url }, { action: "list" }), /401/);
  // Both the old desktop and the revoked phone retain their original
  // credentials. Neither grant exists in the new relay registry.
  for (const token of [config.token, phoneConfig.token]) {
    const result = await fetch(host.url, {
      method: "POST",
      signal: signal(),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ protocol: 2, cursor: 0, packets: [], wait: false }),
    });
    assert.equal(result.status, 401);
  }
  const phone = join(next, "joined");
  await joinReplica({ ...invite, url: host.url }, phone);
  assert.equal(readFileSync(join(phone, "collection.media", "sun.jpg"), "utf8"), "sunlight");
  using db = openCollection(join(phone, "collection.anki2"));
  assert.throws(() => replica(db, config));
  const client = replica(db, read(join(phone, "orbit-sync.json")));
  assert.deepEqual(db.query("SELECT ease FROM revlog"), [[3]]);
  assert.deepEqual(db.query("SELECT name FROM orbit_sets"), [["Revision"]]);
  assert.deepEqual(db.query("SELECT count(*) FROM orbit_set_cards"), [[1]]);
  assert.deepEqual(db.query("SELECT cursor FROM orbit_stream"), [[0]]);
  grade(db, "easy");
  assert.equal((await client.step(false, signal())).pending, 0);
  using desktop = openCollection(join(rotated.mac, "collection.anki2"));
  const trusted = replica(desktop, { ...current, url: host.url });
  assert.equal((await trusted.step(false, signal())).cursor, 1);
  assert.deepEqual(desktop.query("SELECT ease FROM revlog ORDER BY id"), [[3], [4]]);
});

test("a queued answer or an unscanned attachment stops rotation without publishing a relay", async (t) => {
  const { prepare, mac, connect, next, owner } = await source(t);
  await setServicePaused(owner, true, 0);
  const image = join(mac, "collection.media", "sun.jpg");
  writeFileSync(image, "unsent");
  await assert.rejects(prepare(), /Attachments changed/);
  assert(!existsSync(next));
  writeFileSync(image, "sunlight");
  const peer = connect(mac);
  grade(peer.db, "good");
  const pending = peer.pending();
  peer.db.close();
  await assert.rejects(prepare(), /pending/);
  assert(!existsSync(next));
  assert.deepEqual(connect(mac).pending(), pending);
});

test("equal cursors on divergent collection or attachment history cannot seed a rotation", async (t) => {
  const { prepare, mac, next, owner, connect } = await source(t);
  const peer = connect(mac);
  grade(peer.db, "good");
  await peer.step(false, signal());
  peer.db.close();
  await setServicePaused(owner, true, 0);
  for (const [stream, path] of [
    ["attachment", join(mac, "orbit-media", "state.sqlite")],
    ["collection", join(mac, "collection.anki2")],
  ]) {
    using db = new DatabaseSync(path);
    const saved = db.prepare("SELECT digest FROM orbit_checkpoint").get()?.digest;
    assert(saved instanceof Uint8Array);
    db.exec("UPDATE orbit_checkpoint SET digest=randomblob(32)");
    await assert.rejects(prepare(), new RegExp(stream + " history does not match"));
    assert(!existsSync(next));
    db.prepare("UPDATE orbit_checkpoint SET digest=?").run(saved);
  }
});

test("a desktop revoked during maintenance cannot prepare the next generation", async (t) => {
  const { owner, prepare, next } = await source(t);
  await setServicePaused(owner, true, 0);
  await manage(owner, { action: "revoke", id: owner.device });
  await assert.rejects(prepare(), /still be authorized/);
  assert(!existsSync(next));
});

test("a concurrent journal commit invalidates a staged rotation", async (t) => {
  const { mac } = await source(t);
  await assert.rejects(
    withClosedReplica(mac, async (verify) => {
      verify();
      using journal = new DatabaseSync(join(mac, "orbit-media", "state.sqlite"));
      journal.exec("UPDATE files SET stamp='changed' WHERE name='sun.jpg'");
      verify();
    }),
    /profile changed during maintenance/,
  );
});

test("rotation waits for private downloads that still need this generation's seed", async (t) => {
  const { prepare, mac, next, owner } = await source(t);
  await setServicePaused(owner, true, 0);
  {
    using journal = new DatabaseSync(join(mac, "orbit-media", "state.sqlite"));
    journal.exec(
      "INSERT INTO archived_seed(name,hash,size,chunks,next,position,offset,failures,cursor) VALUES('old.png','digest',1,'[]','chunk',0,0,0,1)",
    );
  }
  await assert.rejects(prepare(), /Finish attachment transfers/);
  assert(!existsSync(next));
});
