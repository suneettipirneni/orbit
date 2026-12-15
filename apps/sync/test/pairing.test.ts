import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { devices } from "../devices.ts";
import { enroll } from "../enroll.ts";
import { joinReplica } from "../join.ts";
import { digest } from "../pairing/format.ts";
import { startRelay, grade } from "./fixture.ts";

const local = "http://127.0.0.1:4181/v1/changes";
function original(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "orbit-pair-test-"));
  const cleanup: (() => void | Promise<void>)[] = [];
  t.after(async () => {
    for (const close of cleanup.reverse()) await close();
    rmSync(root, { recursive: true, force: true });
  });
  const source = join(root, "collection.anki2");
  using db = openCollection(source, { create: true });
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Secret prompt", "Sealed answer"];
  db.invoke("AddNote", { note, deckId: "1" });
  grade(db, "easy");
  const shelf = studySetStore(db, "original", "old");
  const [[cid]] = db.query("SELECT id FROM cards");
  shelf.routes.editStudySet({
    action: "create",
    collectionId: "old",
    ids: [Number(cid)],
    name: "From source",
  });
  shelf.close();
  setConfig(
    db,
    "savedFilters",
    { "Due again": "is:due", bad: { private: "unrelated-add-on" } },
    true,
  );
  setConfig(
    db,
    "orbitDeckCovers",
    {
      1: { tone: "berry", scene: "hills", sky: "sun", face: "smile", extra: "unrelated-add-on" },
    },
    true,
  );
  setConfig(db, "flagLabels", { 4: "Memorize" }, true);
  db.query(
    "INSERT INTO config(key,usn,mtime_secs,val) VALUES('addon_private',0,0,CAST('private-pref' AS BLOB))",
  );
  const media = randomBytes(1024 * 1024 + 42);
  const name = "moon 🌙.png";
  writeFileSync(join(db.mediaDirectory, name), media);
  return { root, cleanup, source, media, name };
}

test("enrollment forks a read-only source, authenticates chunks, and catches up from cursor zero", async (t) => {
  const { root, cleanup, source, media, name } = original(t);
  const originalHash = digest(readFileSync(source));
  const { mac, relay, invitation, counts } = await enroll(source, join(root, "pair"), local);
  assert.equal(digest(readFileSync(source)), originalHash);
  assert.deepEqual(counts, { cards: 1, notes: 1, reviews: 1, media: 1 });
  assert.equal(statSync(invitation).mode & 0o777, 0o600);
  const invite = JSON.parse(readFileSync(invitation, "utf8"));
  invite.url = (await startRelay(cleanup, relay)).url;
  const target = join(root, "receiver");
  await assert.rejects(joinReplica({ ...invite, token: "0".repeat(64) }, target), /401/);
  assert.equal(existsSync(target), false);
  await assert.rejects(
    joinReplica({ ...invite, secret: randomBytes(32).toString("base64") }, target),
    /authenticate/,
  );
  assert.equal(existsSync(target), false);
  const objects = join(relay, "objects");
  const ids = readdirSync(objects);
  for (const id of ids) {
    const bytes = readFileSync(join(objects, id));
    assert.equal(digest(bytes), id);
    assert(
      !bytes.includes(name) &&
        !bytes.includes("Secret prompt") &&
        !bytes.includes("From source") &&
        !bytes.includes(media.subarray(0, 32)),
    );
  }
  // Damage the last short media chunk. Revoke access to the already
  // downloaded manifest on retry to prove resume uses the verified cache.
  const last = join(
    objects,
    ids.find((id) => statSync(join(objects, id)).size === 42 + 28)!,
  );
  const sealed = readFileSync(last);
  writeFileSync(last, Buffer.alloc(sealed.length));
  await assert.rejects(joinReplica(invite, target), /Corrupt/);
  assert.equal(existsSync(target), false);
  writeFileSync(last, sealed);
  const manifest = join(objects, invite.manifest);
  writeFileSync(manifest, Buffer.alloc(28));

  using host = openCollection(join(mac, "collection.anki2"));
  const config = {
    ...JSON.parse(readFileSync(join(mac, "orbit-sync.json"), "utf8")),
    url: invite.url,
  };
  const a = replica(host, config);
  const nid = host.query("SELECT id FROM notes")[0][0];
  const note = host.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "Edited after pairing";
  host.invoke("UpdateNotes", { notes: [note] });
  await a.step(false, AbortSignal.timeout(5000));

  await joinReplica(invite, target);
  assert.deepEqual(readFileSync(join(target, "collection.media", name)), media);
  assert.equal(readFileSync(join(target, "collection.anki2")).includes("private-pref"), false);
  assert.equal(
    readdirSync(root).some((name) => name.startsWith(".orbit-")),
    false,
  );
  using peer = openCollection(join(target, "collection.anki2"));
  assert.deepEqual(peer.query("SELECT name FROM orbit_sets"), [["From source"]]);
  assert.deepEqual(peer.query("SELECT count(*) FROM orbit_set_cards"), [[1]]);
  assert.deepEqual(peer.query("SELECT key FROM config WHERE key='addon_private'"), []);
  assert.equal(readFileSync(join(target, "collection.anki2")).includes("unrelated-add-on"), false);
  const library = libraryCommands(peer, "Linked").library();
  assert.deepEqual(library.deckCovers, [
    ["Default", { tone: "berry", scene: "hills", symbol: "none", lettering: "hidden" }],
  ]);
  assert.deepEqual(library.savedSearches, [{ name: "Due again", query: "is:due" }]);
  assert.deepEqual(library.flagLabels, { 4: "Memorize" });
  const device = JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8"));
  assert.equal(invite.version, 2);
  assert.notEqual(device.token, invite.token);
  assert.notEqual(device.token, config.token);
  await assert.rejects(joinReplica(invite, join(root, "another")), /409/);
  const b = replica(peer, device);
  assert.equal(b.status().cursor, 0);
  assert.deepEqual(peer.query("SELECT ease FROM revlog"), [[4]]);
  assert.deepEqual(peer.query("SELECT * FROM cards"), host.query("SELECT * FROM cards"));
  assert.equal((await b.step(false, AbortSignal.timeout(5000))).cursor, 1);
  assert.deepEqual(peer.query("SELECT flds FROM notes"), host.query("SELECT flds FROM notes"));
  await assert.rejects(joinReplica(invite, target), /cannot be replaced/);
  peer.close();
  await assert.rejects(enroll(peer.databasePath, join(root, "relink"), local), /unlinked/);
  assert.equal(existsSync(join(root, "relink")), false);
});

test("refuse existing destinations, nonlocal cleartext and symlinked media", async (t) => {
  const { source, root } = original(t);
  const dest = join(root, "pair");
  await assert.rejects(enroll(source, root, local), /EEXIST/);
  await assert.rejects(enroll(source, dest, "http://example.org/v1/changes"), /HTTPS/);
  symlinkSync(source, join(root, "collection.media", "linked"));
  await assert.rejects(enroll(source, dest, local), /symlink/);
  assert.equal(existsSync(dest), false);
  assert.ok(existsSync(source));
});

test("the operator can invite a second installation, identify its session and revoke it without sharing owner access", async (t) => {
  const { root, cleanup, source } = original(t);
  const pair = join(root, "pair");
  const { relay, mac } = await enroll(source, pair, local);
  const ownerFile = join(pair, "owner.json");
  const owner = JSON.parse(readFileSync(ownerFile, "utf8"));
  assert.equal(statSync(ownerFile).mode & 0o777, 0o600);
  assert.equal(statSync(join(relay, "access.sqlite")).mode & 0o777, 0o600);
  assert(!existsSync(join(relay, "token")));
  const desktop = JSON.parse(readFileSync(join(mac, "orbit-sync.json"), "utf8"));
  const registry = readFileSync(join(relay, "access.sqlite"));
  for (const secret of [owner.token, owner.seed.secret, desktop.key, desktop.token]) {
    assert(!registry.includes(secret));
  }
  owner.url = (await startRelay(cleanup, relay)).url;
  writeFileSync(ownerFile, JSON.stringify(owner));
  const file = join(pair, "second.orbit");
  const waiting = await devices(pair, "invite", file);
  await assert.rejects(devices(pair, "invite", file), /EEXIST/);
  const invite = JSON.parse(readFileSync(file, "utf8"));
  const id = digest(Buffer.from(invite.token)).slice(0, 16);
  assert(waiting.some((s) => s.id === id && s.status === "waiting"));
  assert(!readFileSync(file).includes(owner.token));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const target = join(root, "second");
  await joinReplica(invite, target);
  const session = (await devices(pair, "list")).find((s) => s.invitation === id);
  assert(session && session.status === "active");
  const revoked = await devices(pair, "revoke", session.id);
  assert.equal(revoked.find((s) => s.id === session.id)?.status, "revoked");
  assert.equal(revoked.find((s) => s.id === owner.device)?.status, "active");
});

for (const role of ["publisher", "receiver"]) {
  for (const change of ["deletion", "replacement"]) {
    test(`external ${change} on the ${role} recovers a private copy after restart`, async (t) => {
      const { root, cleanup, source, name, media } = original(t);
      const { mac, relay, invitation } = await enroll(source, join(root, "pair"), local);
      const { url } = await startRelay(cleanup, relay);
      const folder = role === "publisher" ? mac : join(root, "receiver");
      if (role === "receiver") {
        const invite = JSON.parse(readFileSync(invitation, "utf8"));
        // Small libraries download eagerly. This device starts with the
        // whole file and has no unfinished download to resume.
        assert.equal(await joinReplica({ ...invite, url }, folder), 0);
      }
      const config = JSON.parse(readFileSync(join(folder, "orbit-sync.json"), "utf8"));
      const directory = join(folder, "collection.media");
      const live = join(directory, name);
      const journal = join(folder, "orbit-media");
      const open = () => {
        const client = openOrbitMedia(directory, { ...config, url });
        cleanup.push(() => client.close());
        return client;
      };
      const client = open();
      assert.deepEqual(readFileSync(live), media);
      assert.equal((await client.status()).seedRemaining, undefined);
      const checkLive = (path: string) => {
        if (change === "deletion") assert(!existsSync(path));
        else assert.equal(readFileSync(path, "utf8"), "new recording");
      };
      if (change === "deletion") unlinkSync(live);
      else writeFileSync(live, "new recording");
      const result = await client.step(false);
      assert.equal(result.cursor, 1);
      assert.deepEqual((await client.conflicts(null, name)).entries, []);
      assert.equal(result.seedRemaining, 1);
      if (role === "receiver") {
        // The publisher can still read the original. Replaying this same
        // change must retain the local bytes without fetching them again.
        const owner = JSON.parse(readFileSync(join(mac, "orbit-sync.json"), "utf8"));
        const peer = openOrbitMedia(join(mac, "collection.media"), { ...owner, url });
        cleanup.push(() => peer.close());
        const replay = await peer.step(false);
        assert.equal(replay.cursor, 1);
        assert.equal(replay.seedRemaining, undefined);
        assert.deepEqual(readFileSync(join(mac, "orbit-media", digest(media))), media);
        checkLive(join(mac, "collection.media", name));
      }
      assert(!readFileSync(join(journal, "seed.json")).includes(config.seedKey));
      // First chunk is durable, but it cannot yet satisfy a history read.
      assert.equal((await client.step(false)).seedRemaining, 1);
      client.close();

      const resumed = open();
      const page = await resumed.step(false);
      assert.equal(page.seedRemaining, undefined);
      assert.equal(page.cursor, 1);
      assert(page.keys?.includes("media-history:" + name));
      assert.deepEqual((await resumed.conflicts(null, name)).entries, [
        { cursor: 1, name, previous: digest(media), incoming: null },
      ]);
      assert.deepEqual(readFileSync(join(journal, digest(media))), media);
      checkLive(live);
      assert.deepEqual((await resumed.pending()).packets, []);
    });
  }
}
