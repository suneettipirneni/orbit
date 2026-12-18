import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { createSyncController } from "../../../packages/collection/src/native/sync/index.ts";
import { originalRemote } from "./rollback-remote.ts";
import { skipStockAnki } from "./stock-anki.ts";
import { grade } from "./fixture.ts";
import { enroll } from "../enroll.ts";
import { rollback } from "../rollback.ts";

function original(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "orbit-rollback-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "original");
  mkdirSync(dir);
  const source = join(dir, "collection.anki2");
  using db = openCollection(source, { create: true });
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (const question of ["Sun", "Moon", "Venus"]) {
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [question, "Sky"];
    db.invoke("AddNote", { note, deckId: "1" });
  }
  grade(db, "easy");
  return { root, source };
}

const url = "http://127.0.0.1:4181/v1/changes";
test("rollback keeps offline work on both copies and publishes a signed-out local profile", async (t) => {
  const { root, source } = original(t);
  const before = readFileSync(source);
  const { mac } = await enroll(source, join(root, "pair"), url);
  const file = join(mac, "collection.anki2");
  const config = JSON.parse(readFileSync(join(mac, "orbit-sync.json"), "utf8"));
  const active = openCollection(file);
  const peer = replica(active, config);
  grade(active, "good");
  active.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
  const [[card, nid]] = active.query("SELECT id,nid FROM cards ORDER BY id LIMIT 1");
  const note = active.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "New offline answer";
  active.invoke("UpdateNotes", { notes: [note] });
  const shelf = studySetStore(active, "User 1", "paired");
  const set = shelf.routes.editStudySet({
    action: "create",
    collectionId: "paired",
    name: "Stars",
    ids: [Number(card)],
  })!;
  shelf.close();
  const pending = peer.pending();
  active.close();
  writeFileSync(join(mac, "collection.media", "offline.png"), "new image");
  const paired = readFileSync(file);
  const target = join(root, "rollback");
  const { local, sets, pending: count } = await rollback(mac, target);
  assert.equal(count, 4);
  assert.equal(sets, 1);
  assert.deepEqual(readFileSync(source), before);
  assert.deepEqual(readFileSync(file), paired);
  assert.equal(readFileSync(join(local, "collection.media", "offline.png"), "utf8"), "new image");
  for (const name of ["orbit-sync.json", ".orbit-sync.json", "orbit-media"])
    assert(!existsSync(join(local, name)));
  const dbPath = join(local, "collection.anki2");
  for (const secret of [config.key, config.token, ...pending.packets.map((p) => p.id)])
    assert(!readFileSync(dbPath).includes(Buffer.from(secret)));
  {
    using db = openCollection(dbPath);
    const sync = createSyncController(db, "User 1", () => {});
    assert.equal(sync.routes.syncOverview().mode, "local");
    sync.startAutomatic();
    assert.equal(sync.busy, false);
    await sync.shutdown();
    assert.deepEqual(db.query("SELECT ease FROM revlog ORDER BY id"), [[4], [3]]);
    assert.deepEqual(db.query("SELECT name FROM decks WHERE id=1"), [["Astronomy"]]);
    assert.equal(
      db.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1],
      "New offline answer",
    );
    const saved = studySetStore(db, "User 1", "local");
    assert.deepEqual(saved.routes.studySetCards({ collectionId: "local", id: set }).ids, [
      Number(card),
    ]);
    saved.close();
    grade(db, "easy");
  }
  using originalPeer = openCollection(file);
  assert.deepEqual(replica(originalPeer, config).pending(), pending);
  assert.deepEqual(originalPeer.query("SELECT count(*) FROM revlog"), [[2]]);
  await assert.rejects(rollback(mac, target), /EEXIST/);
});

test("rollback rejects a nested destination and removes unpublished copies on failure", async (t) => {
  const { root, source } = original(t);
  const { mac } = await enroll(source, join(root, "pair"), url);
  await assert.rejects(rollback(mac, join(mac, "collection.media", "copy")), /outside/);
  {
    using db = openCollection(join(mac, "collection.anki2"));
    db.query("CREATE TABLE orbit_unknown(data TEXT)");
  }
  const target = join(root, "unpublished");
  await assert.rejects(rollback(mac, target), /Unrecognized Orbit data/);
  assert(!existsSync(target));
});

test(
  "a fresh Anki download after rollback still sees the original remote",
  { skip: skipStockAnki },
  async (t) => {
    const { root, source } = original(t);
    const { verifyRemote } = await originalRemote(t, root, source);
    const { mac } = await enroll(source, join(root, "pair"), url);
    {
      using db = openCollection(join(mac, "collection.anki2"));
      replica(db, JSON.parse(readFileSync(join(mac, "orbit-sync.json"), "utf8")));
      grade(db, "good");
      db.invoke("RenameDeck", { deckId: 1, newName: "Orbit-only" });
    }
    const { local } = await rollback(mac, join(root, "local"));
    using db = openCollection(join(local, "collection.anki2"));
    assert.deepEqual(db.query("SELECT ease FROM revlog ORDER BY id"), [[4], [3]]);
    assert.deepEqual(db.query("SELECT name FROM decks WHERE id=1"), [["Orbit-only"]]);
    db.close();
    verifyRemote(local);
  },
);

test("rollback refuses to publish a collection while a new image is still being saved", async (t) => {
  const { root, source } = original(t);
  const { mac } = await enroll(source, join(root, "pair"), url);
  const target = join(root, "incomplete");
  const file = join(mac, "collection.anki2");
  {
    using db = openCollection(file);
    replica(db, JSON.parse(readFileSync(join(mac, "orbit-sync.json"), "utf8")));
    writeFileSync(join(db.mediaDirectory, "new.png"), "picture");
    const [[nid]] = db.query("SELECT min(id) FROM notes");
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[1] = '<img src="new.png">';
    db.invoke("UpdateNotes", { notes: [note] });
  }
  await assert.rejects(rollback(mac, target), /Finish saving attachments/);
  assert(!existsSync(target));
  assert.equal(readFileSync(join(mac, "collection.media", "new.png"), "utf8"), "picture");
});
