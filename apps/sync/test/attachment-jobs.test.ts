import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openMediaJournal, type CoreCollection } from "../../../packages/anki-core/src/index.ts";
import type { Model } from "../../../packages/collection/src/native/editor/model.ts";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { fixture, grade } from "./fixture.ts";

type Job = { id: string; hash: string; name: string; pack: string; offset: number; size: number };
const jobs = (db: CoreCollection, review: string[] = []) =>
  db.invoke<{ jobs: Job[]; pending: number }>("OrbitSync", { action: "mediaJobs", review });
const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
function save(db: CoreCollection, html: string) {
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = html;
  db.invoke("UpdateNotes", { notes: [note] });
}

test("a failed attachment or outbox write rolls back the note and all its jobs", (t) => {
  const { mac, connect } = fixture(t);
  const peer = connect(mac);
  const before = peer.db.query("SELECT flds FROM notes");
  writeFileSync(join(peer.db.mediaDirectory, "sound.wav"), "sound");
  for (const table of ["orbit_media_jobs", "orbit_outbox"]) {
    peer.db.query(`CREATE TEMP TRIGGER full BEFORE INSERT ON ${table}
      BEGIN SELECT RAISE(ABORT,'full disk'); END`);
    assert.throws(() => save(peer.db, "Listen [sound:sound.wav]"));
    peer.db.query("DROP TRIGGER full");
    assert.deepEqual(peer.db.query("SELECT flds FROM notes"), before);
    assert.equal(peer.status().pending, 0);
    assert.equal(jobs(peer.db).pending, 0);
  }
  grade(peer.db, "easy");
  assert.equal(jobs(peer.db).pending, 0);
});

test("template edits preserve the selected files before a later offline replacement", async (t) => {
  const { mac, connect, config } = fixture(t);
  const { db } = connect(mac);
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const model = db.invoke<Model>("GetNotetype", { ntid });
  const before = structuredClone(model);
  const face = model.templates[0].config;
  face.qFormat += '<img src="map%20key.png?size=2"><img src="{{Front}}.png">';
  face.aFormat += "[sound:answer.wav]";
  face.qFormatBrowser = '<img src="_preview.png">';
  face.aFormatBrowser = "[sound:preview.wav]";
  model.config.css += "@font-face {font-family: Orbit; src: url('_font.woff')}";
  model.config.css += `.card { background: url(night%20sky.png?v=2) }
    /* url(unused.png) */ .back { background: url(https://example.org/unused.png) }`;
  const files = [
    "_font.woff",
    "_preview.png",
    "answer.wav",
    "map key.png",
    "night sky.png",
    "preview.wav",
  ];
  for (const file of [...files, "{{Front}}.png", "unused.png"])
    writeFileSync(join(db.mediaDirectory, file), file);

  // No note changed. The template save is the only opportunity to
  // preserve these bytes before another program replaces the files.
  db.query(`CREATE TEMP TRIGGER full BEFORE INSERT ON orbit_media_jobs
    WHEN new.name='answer.wav' BEGIN SELECT RAISE(ABORT,'full disk'); END`);
  assert.throws(() => db.invoke("UpdateNotetype", model), /DbError/);
  db.query("DROP TRIGGER full");
  assert.deepEqual(db.invoke("GetNotetype", { ntid }), before);
  assert.equal(jobs(db).pending, 0);
  assert.deepEqual(db.query("SELECT 1 FROM orbit_outbox"), []);

  db.invoke("UpdateNotetype", model);
  for (const file of files) writeFileSync(join(db.mediaDirectory, file), "replacement");
  db.close();
  const batch = jobs(connect(mac).db);
  assert.deepEqual(
    batch.jobs.map(({ name, hash }) => [name, hash]),
    files.map((name) => [name, digest(name)]),
  );
  // Staging verifies each archived byte range against its saved digest.
  const journal = openMediaJournal(join(mac, "collection.media"), config.key);
  const staged = await journal<{ ids: string[] }>("stage", batch);
  assert.deepEqual(
    staged.ids,
    batch.jobs.map((job) => job.id),
  );
});

test("all local references survive restart without following links or requiring missing files", async (t) => {
  const { mac, connect, config } = fixture(t);
  const { db } = connect(mac);
  const names = Array.from({ length: 70 }, (_, i) => "photo " + i + ".png");
  for (const name of names) writeFileSync(join(db.mediaDirectory, name), name);
  writeFileSync(join(db.mediaDirectory, "a&b.mp3"), "");
  symlinkSync(join(mac, "orbit-sync.json"), join(db.mediaDirectory, "linked.png"));
  const html =
    names.map((name) => `<img src="${name}">`).join("") +
    '[sound:a&amp;b.mp3][sound:a&amp;b.mp3]<img src="linked.png"><img src="missing.png"><img src="../orbit-sync.json">';
  save(db, html);
  save(db, html + " same files");
  db.close();
  const peer = connect(mac);
  const batch = jobs(peer.db);
  assert.equal(batch.pending, 71);
  assert.equal(batch.jobs.length, 64);
  const first = jobs(peer.db, ["[sound:a&amp;b.mp3]"]);
  assert.deepEqual(
    first.jobs.map((j) => [j.name, j.hash]),
    [["a&b.mp3", digest("")]],
  );
  assert.equal(first.pending, batch.pending);
  assert(!JSON.stringify(peer.pending()).includes("photo 1.png"));
  const journal = openMediaJournal(peer.db.mediaDirectory, config.key);
  const pack = join(mac, "orbit-media", "save-" + first.jobs[0].pack + ".pack");
  for (const count of [70, 6, 0]) {
    const page = count === 70 ? first : jobs(peer.db);
    const { ids } = await journal<{ ids: string[] }>("stage", page);
    peer.db.invoke("OrbitSync", { action: "finishMediaJobs", ids });
    assert.equal(jobs(peer.db).pending, count);
    assert.equal(existsSync(pack), count > 0);
  }
  assert.equal((await journal<{ pending: number }>("status")).pending, 71);
});

test("a crash after media commit retries only the receipt and keeps later versions", async (t) => {
  const { mac, connect, config } = fixture(t);
  const { db } = connect(mac);
  const file = join(db.mediaDirectory, "voice.wav");
  writeFileSync(file, "first");
  save(db, "One [sound:voice.wav]");
  const first = jobs(db);
  const journal = openMediaJournal(db.mediaDirectory, config.key);
  const receipt = await journal<{ ids: string[] }>("stage", first);
  assert.deepEqual(receipt.ids, [first.jobs[0].id]);
  writeFileSync(file, "second");
  save(db, "Two [sound:voice.wav]");
  db.close();
  const peer = connect(mac);
  const after = jobs(peer.db);
  assert.deepEqual(
    after.jobs.map((j) => j.hash),
    [digest("first"), digest("second")],
  );
  const reopened = openMediaJournal(peer.db.mediaDirectory, config.key);
  await reopened("stage", after);
  await reopened("stage", first);
  assert.equal((await reopened<{ pending: number }>("status")).pending, 2);
  peer.db.invoke("OrbitSync", { action: "finishMediaJobs", ...receipt });
  assert.deepEqual(jobs(peer.db).jobs, after.jobs.slice(1));
  assert(!existsSync(join(mac, "orbit-media", "save-" + first.jobs[0].pack + ".pack")));
  assert(existsSync(join(mac, "orbit-media", "save-" + after.jobs[1].pack + ".pack")));
});

test("damaged archived bytes cannot advance the handoff or partially publish a batch", async (t) => {
  const { mac, connect, config } = fixture(t);
  const { db } = connect(mac);
  for (const name of ["one", "two"]) writeFileSync(join(db.mediaDirectory, name), name);
  save(db, '<img src="one"><img src="two">');
  const batch = jobs(db);
  assert.equal(batch.pending, 2);
  const second = join(mac, "orbit-media", "save-" + batch.jobs[1].pack + ".pack");
  assert.equal(readFileSync(second, "utf8"), "onetwo");
  writeFileSync(second, "oneBAD");
  writeFileSync(join(db.mediaDirectory, "two"), "different");
  const journal = openMediaJournal(db.mediaDirectory, config.key);
  await assert.rejects(journal("stage", batch), /Damaged saved attachment/);
  assert.equal((await journal<{ pending: number }>("status")).pending, 0);
  assert.deepEqual(jobs(db), batch);
  // Restoring only the working file is sufficient when its checksum matches.
  writeFileSync(join(db.mediaDirectory, "two"), "two");
  await journal("stage", batch);
  assert.equal((await journal<{ pending: number }>("status")).pending, 2);
});

test("the workspace sends saved bytes before a later replacement and deletion after restart", async (t) => {
  const { mac, phone, connect, config, configFor, startRelay, cleanup } = fixture(t);
  const { db } = connect(mac);
  const bytes = Buffer.alloc(275000, 9);
  const file = join(db.mediaDirectory, "voice.wav");
  const image = join(db.mediaDirectory, "image.png");
  writeFileSync(file, bytes);
  writeFileSync(image, "at save");
  save(db, 'Listen [sound:voice.wav]<img src="image.png">');
  db.close();
  // The process died before a directory scan or media journal existed.
  writeFileSync(file, "replacement");
  unlinkSync(image);
  config.url = (await startRelay()).url;
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const engine = startWorkspaceEngine({
    databasePath: join(mac, "collection.anki2"),
    profile: "Mac",
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  const remote = connect(phone);
  const media = openOrbitMedia(remote.db.mediaDirectory, configFor(phone));
  cleanup.push(() => media.close());
  assert.equal((await engine.call("orbitMediaStatus", {}))?.pending, 2);
  await engine.call("orbitSyncStep", { wait: false });
  await remote.step(false, AbortSignal.timeout(5000));
  assert.equal(remote.db.query("SELECT count(*) FROM notes WHERE flds LIKE 'Listen %'")[0][0], 1);
  for (let i = 0; i < 12; i++) {
    const result = await engine.call("orbitMediaStep", { wait: false });
    if (!result?.pending && !result?.more) break;
  }
  for (let i = 0; i < 12 && (await media.status()).cursor < 6; i++) await media.step(false);
  assert.equal((await media.status()).cursor, 6);
  assert.deepEqual(readFileSync(join(phone, "orbit-media", digest(bytes))), bytes);
  assert.equal(readFileSync(join(phone, "orbit-media", digest("at save")), "utf8"), "at save");
  assert.equal(readFileSync(join(remote.db.mediaDirectory, "voice.wav"), "utf8"), "replacement");
  assert.throws(() => readFileSync(join(remote.db.mediaDirectory, "image.png")), /ENOENT/);
  assert.equal((await engine.call("orbitMediaStatus", {}))?.pending, 0);
});
