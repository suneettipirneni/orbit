import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createSeedWriter, openCollection } from "@orbit/anki-core";
import { downloadSeed, readSeedManifest } from "../pairing/download.ts";
import { chunkSize, type Invite } from "../pairing/format.ts";
import { certificate, generation } from "../pairing/membership.ts";

function profile(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "orbit-profile-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const db = openCollection(join(folder, "collection.anki2"), { create: true });
  const stage = join(folder, "stage");
  const enroll = () =>
    db.invoke<{
      owner: { signingSeed: string; owner: string; invite: Invite };
      link: { token: string; key: string; seedKey: string };
      plan: { generation: string; grants: object[]; manifest: string; ids: string[] };
    }>("OrbitProfile", {
      action: "enroll",
      folder,
      stage,
      client: "ios",
      url: "https://example.com/v1/changes",
    });
  return { db, folder, stage, cache: join(stage, "objects"), enroll };
}

test("mobile enrollment publishes only signed grants and ciphertext readable on desktop", async (t) => {
  const local = profile(t);
  using db = local.db;
  const audio = Buffer.alloc(chunkSize + 1, 123);
  writeFileSync(join(db.mediaDirectory, "audio.mp3"), audio);
  writeFileSync(join(db.mediaDirectory, "empty"), "");
  const { owner, link, plan } = local.enroll();
  const { invite } = owner;
  const seed = Buffer.from(owner.signingSeed, "base64").toString("hex");
  const persisted = readFileSync(join(local.stage, "plan"), "utf8");
  assert.deepEqual(JSON.parse(persisted), plan);
  for (const credential of [
    seed,
    owner.signingSeed,
    owner.owner,
    invite.secret,
    invite.token,
    link.token,
    link.key,
    link.seedKey,
  ]) {
    assert(!persisted.includes(credential));
  }
  assert.equal(plan.generation, generation(seed));
  assert.equal(plan.manifest, invite.manifest);
  assert.deepEqual(plan.grants, [
    { role: "owner", client: "owner", ...certificate(seed, "owner", owner.owner) },
    { role: "device", client: "ios", ...certificate(seed, "device", link.token) },
    { role: "invite", client: "invitation", ...certificate(seed, "invite", invite.token) },
  ]);
  for (const renew of [false, true]) {
    const material = db.invoke<{ invite: Invite; proof: object }>("OrbitProfile", {
      action: "pairingMaterial",
      owner,
      renew,
    });
    assert.equal(material.invite.token !== invite.token, renew);
    assert(!("signingSeed" in material));
    assert.deepEqual(material.proof, {
      role: "invite",
      client: "invitation",
      ...certificate(seed, "invite", material.invite.token),
    });
  }
  const dest = join(local.folder, "desktop");
  mkdirSync(dest);
  const restored = await downloadSeed(invite, dest, local.cache, undefined, true);
  assert.equal(restored.config.seedKey, link.seedKey);
  assert.deepEqual(readFileSync(join(dest, "collection.media", "audio.mp3")), audio);
  assert.equal(readFileSync(join(dest, "collection.media", "empty")).length, 0);
  assert.deepEqual(db.invoke("OrbitSync", { action: "inspectReplica" }), { state: "local" });
  db.invoke("OrbitSync", { action: "enable", key: link.key });
  assert.throws(local.enroll, /Already paired/);
});

test("snapshot installation rechecks the cache and rejects authenticated path traversal", async (t) => {
  const local = profile(t);
  using db = local.db;
  writeFileSync(join(db.mediaDirectory, "photo.jpg"), "photo");
  const {
    owner: { invite },
    link,
  } = local.enroll();
  const { cache, stage } = local;
  const { manifest, key } = await readSeedManifest(invite, stage, cache, undefined, "local");
  const download = { cache, invite };
  const plan = () =>
    db.invoke<{ missing: string[]; link: object }>("OrbitProfile", {
      action: "planSnapshot",
      download,
      linkOnly: false,
    });
  assert.deepEqual(plan().missing, []);
  assert.deepEqual(plan().link, { ...link, token: invite.token });
  const bad = await createSeedWriter(cache, key).manifest({
    ...manifest,
    media: [{ ...manifest.media[0], name: "../escape" }],
  });
  assert.throws(
    () =>
      db.invoke("OrbitProfile", {
        action: "planSnapshot",
        download: { cache, invite: { ...invite, manifest: bad } },
        linkOnly: false,
      }),
    /Invalid snapshot entry/,
  );
  const id = manifest.database.chunks[0];
  writeFileSync(join(cache, id), Buffer.alloc(50));
  const dest = join(local.folder, "install");
  mkdirSync(dest);
  assert.throws(
    () => db.invoke("OrbitProfile", { action: "restoreSnapshot", download, stage: dest }),
    /Missing snapshot object/,
  );
  assert.deepEqual(plan().missing, [id]);
});

test("renderer entry points cannot run trusted host commands or cross journal boundaries", (t) => {
  const { db: connection, folder } = profile(t);
  using db = connection;
  for (const [action, attempted] of [
    ["journal", "enable"],
    ["replay", "resolveConflict"],
    ["mediaJournal", "exportConflict"],
    ["mediaJournal", "seedChunk"],
  ]) {
    assert.throws(
      () =>
        db.invoke("OrbitProfile", {
          action,
          paired: true,
          folder,
          review: [],
          payload: JSON.stringify({ action: attempted }),
        }),
      /Unsupported|Invalid replay/,
    );
  }
  assert.throws(() =>
    db.invoke("OrbitProfile", { action: "study", paired: false, input: { action: "enroll" } }),
  );
  const actual = db.invoke<{ result: string; effects: object }>("OrbitProfile", {
    action: "study",
    paired: false,
    input: { action: "decks" },
  });
  assert.deepEqual(JSON.parse(actual.result), db.invoke("OrbitStudy", { action: "decks" }));
  assert.deepEqual(actual.effects, { tables: [], priority: null, media: false, widgets: false });
});
