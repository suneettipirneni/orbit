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
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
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
  assert.deepEqual(peer.query("SELECT key FROM config WHERE key='addon_private'"), []);
  const b = replica(peer, JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8")));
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
