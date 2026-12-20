import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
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

test("fresh mobile installation hands off a complete staged library exactly once", (t) => {
  const { db, folder, cache, enroll } = profile(t);
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "recording");
  const {
    owner: { invite },
  } = enroll();
  // The installer owns the backend from here. It opens the staged database
  // and closes it on finish, leaving the final directory swap to the host.
  db.invoke("CloseCollection");
  const install = <T = unknown>(step: string, data: object = {}) =>
    db.invoke<T>("OrbitProfile", { action: "installation", step, ...data });
  const target = join(folder, "paired");
  const begin = { mode: "fresh", target, invite };
  assert.throws(() => install("stage"), /No installation in progress/);
  assert.throws(() => install("begin", { ...begin, target: folder }), /selected library/);
  const pending = install<{ cache: string }>("begin", begin);
  assert.throws(() => install("begin", begin), /already in progress/);
  const plan = () =>
    install<{ missing: string[]; manifest: boolean }>("plan", { token: invite.token });
  assert.ok(plan().manifest);
  cpSync(cache, pending.cache, { recursive: true });
  assert.deepEqual(plan(), { missing: [], manifest: false });
  const { account, plan: staged } = install<{ account: string; plan: { rebuild: boolean } }>(
    "stage",
  );
  assert.equal(staged.rebuild, false);
  assert.throws(() => install("stage"), /already staged/);
  assert.throws(() => install("accepted"), /Recovery unavailable/);
  assert.throws(() => install("pending"), /Recovery unavailable/);
  const { stage, replace } = install<{ stage: string; replace: boolean }>("finish");
  assert.equal(replace, false);
  assert.equal(existsSync(target), false);
  assert.equal(readFileSync(join(stage, "orbit-account"), "utf8"), account);
  assert.equal(readFileSync(join(stage, "collection.media", "voice.mp3"), "utf8"), "recording");
  assert.throws(() => install("finish"), /Recovery unavailable/);
});

test("mobile deck export finds nested decks and reimport skips existing notes", (t) => {
  const source = profile(t);
  using db = source.db;
  const dest = profile(t);
  using copy = dest.db;
  const { id } = db.invoke<{ id: string }>("AddDeck", {
    ...db.invoke<object>("NewDeck"),
    name: "Fieldwork::Rocks",
  });
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Rock", "Shale"];
  db.invoke("AddNote", { deckId: id, note });
  function exportDeck(deckId: string) {
    return db.invoke<{ path: string }>("OrbitProfile", {
      action: "exportDeck",
      directory: source.folder,
      id: deckId,
    }).path;
  }
  const importDeck = (file: string) =>
    copy.invoke("OrbitProfile", { action: "importDeck", file, scheduling: false });
  assert.throws(() => exportDeck("no-such-deck"), /Deck not found/);
  assert.throws(() => importDeck(source.folder), /deck package/);
  const file = exportDeck(id);
  assert.match(file, /Rocks\.apkg$/);
  assert.deepEqual(importDeck(file), { added: 1, skipped: 0 });
  assert.deepEqual(importDeck(file), { added: 0, skipped: 1 });
  assert.equal(copy.query("select count(*) from notes")[0][0], 1);
});

test("widget snapshots use the supplied day boundaries and expose counts without card content", (t) => {
  const local = profile(t);
  using db = local.db;
  const { daysElapsed: today, nextDayAt } = db.invoke<{ daysElapsed: number; nextDayAt: string }>(
    "SchedTimingToday",
  );
  const cutoff = Number(nextDayAt);
  const boundaries = Array.from({ length: 8 }, (_, i) => (cutoff - (7 - i) * 86400) * 1000);
  const widget = (week: number[]) =>
    db.invoke("OrbitProfile", { action: "widget", today, cutoff, boundaries: week });
  assert.throws(() => widget(boundaries.slice(1)), /Invalid study week/);
  assert.throws(() => widget(boundaries.map((day) => day + 1000)), /Invalid study week/);
  const { effects } = db.invoke<{ effects: object }>("OrbitProfile", {
    action: "study",
    paired: false,
    input: {
      action: "submitNote",
      draft: {
        deckID: "1",
        labels: ["Front", "Back"],
        fields: ["Private question", "Private answer"],
        tags: "",
      },
    },
  });
  assert.deepEqual(effects, { tables: [], widgets: true, media: false, priority: null });
  assert.deepEqual(widget(boundaries), {
    dayStart: boundaries[6] / 1000,
    nextDay: cutoff,
    newCards: 1,
    learning: 0,
    review: 0,
    answers: Array(7).fill(0),
    studySeconds: 0,
    forecast: Array(7).fill(0),
  });
});
