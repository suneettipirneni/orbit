import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openMediaJournal, type CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { fixture } from "./fixture.ts";

const retired = (db: CoreCollection) => db.query("SELECT pack FROM orbit_retired_packs");
const poll = (db: CoreCollection) =>
  db.invoke<{ jobs: unknown[] }>("OrbitSync", { action: "mediaJobs", review: [] });

async function staged(t: TestContext) {
  const group = fixture(t);
  const { db } = group.connect(group.mac);
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  writeFileSync(join(db.mediaDirectory, "voice.wav"), "recording");
  note.fields[0] = "Listen [sound:voice.wav]";
  db.invoke("UpdateNotes", { notes: [note] });
  const [[pack]] = db.query("SELECT pack FROM orbit_media_jobs");
  const file = join(group.mac, "orbit-media", `save-${pack}.pack`);
  const journal = openMediaJournal(db.mediaDirectory, group.config.key);
  const { ids } = await journal<{ ids: string[] }>("stage", poll(db));
  assert.equal(ids.length, 1);
  const finish = () => db.invoke("OrbitSync", { action: "finishMediaJobs", ids });
  return { group, db, pack, file, finish };
}

test("the last job and the intent to remove its file commit together", async (t) => {
  const { db, file, finish, pack } = await staged(t);
  db.query(
    "CREATE TEMP TRIGGER block BEFORE INSERT ON orbit_retired_packs BEGIN SELECT RAISE(IGNORE); END",
  );
  assert.throws(finish);
  assert.deepEqual(db.query("SELECT pack FROM orbit_media_jobs"), [[pack]]);
  assert.deepEqual(retired(db), []);
  assert.equal(readFileSync(file, "utf8"), "recording");
  db.query("DROP TRIGGER block");
  // Simulate losing the final bookkeeping commit after unlink succeeded.
  db.query(
    "CREATE TEMP TRIGGER crash BEFORE DELETE ON orbit_retired_packs BEGIN SELECT RAISE(ABORT,'full'); END",
  );
  finish();
  assert(!existsSync(file));
  assert.deepEqual(retired(db), [[pack]]);
  db.query("DROP TRIGGER crash");
  poll(db);
  assert.deepEqual(retired(db), []);
});

test("idle restart reclaims only the acknowledged pack and sealed bytes still reach a peer", async (t) => {
  const { group, db, file, pack, finish } = await staged(t);
  const other = join(group.mac, "orbit-media", "save-0123456789abcdef01234567.pack");
  writeFileSync(other, "unrelated");
  renameSync(file, file + ".saved");
  symlinkSync(other, file);
  finish();
  assert(lstatSync(file).isSymbolicLink());
  assert.deepEqual(retired(db), [[pack]]);
  db.close();
  unlinkSync(file);
  renameSync(file + ".saved", file);
  group.config.url = (await group.startRelay()).url;
  const restarted = group.connect(group.mac).db;
  poll(restarted);
  assert(!existsSync(file));
  assert.deepEqual(retired(restarted), []);
  assert.equal(readFileSync(other, "utf8"), "unrelated");
  const peer = group.connect(group.phone).db;
  for (const [directory, config] of [
    [restarted.mediaDirectory, group.config],
    [peer.mediaDirectory, group.configFor(group.phone)],
  ] as const) {
    const device = openOrbitMedia(directory, config);
    group.cleanup.push(() => device.close());
    for (let step = 0; ; step++) {
      assert(step < 12);
      const state = await device.step(false);
      if (!state.pending && !state.more) break;
    }
  }
  assert.equal(readFileSync(join(peer.mediaDirectory, "voice.wav"), "utf8"), "recording");
});

test("a restored job overrides a stale retirement and blocked entries cannot starve later packs", async (t) => {
  const { db, file, finish } = await staged(t);
  db.query("INSERT INTO orbit_retired_packs(pack) SELECT pack FROM orbit_media_jobs");
  db.invoke("OrbitSync", { action: "finishMediaJobs", ids: [] });
  assert.equal(readFileSync(file, "utf8"), "recording");
  // Simulate a full page of invalid IDs from damaged local metadata.
  // The next pass must reach the real pack without trusting those paths.
  db.query(
    "WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<64) INSERT INTO orbit_retired_packs(pack) SELECT '../'||i FROM n",
  );
  finish();
  assert(existsSync(file));
  assert.equal(retired(db).length, 65);
  poll(db);
  assert(!existsSync(file));
  assert.equal(retired(db).length, 64);
});
