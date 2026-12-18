import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { syncProfile } from "../../../packages/collection/src/native/sync/profile.ts";
import { beginMigration, resumeMigration } from "../migration/journal.ts";
import { tree } from "../migration/files.ts";
import { grade, startRelay } from "./fixture.ts";
import { joinReplica } from "../join.ts";
import { originalRemote } from "./rollback-remote.ts";
import { runStockAnki, skipStockAnki } from "./stock-anki.ts";

const url = "http://127.0.0.1:4181/v1/changes";
function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), "orbit-migrate-"));
  const profile = join(base, "old"),
    root = join(base, "migration");
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(profile);
  const path = join(profile, "collection.anki2");
  using db = openCollection(path, { create: true });
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (const question of ["Sun", "Moon", "Venus"]) {
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [question, "Sky"];
    db.invoke("AddNote", { note, deckId: "1" });
  }
  grade(db, "easy");
  const shelf = studySetStore(db, "old", "first");
  shelf.routes.editStudySet({
    action: "create",
    collectionId: "first",
    name: "Stars",
    ids: [Number(db.query("SELECT min(id) FROM cards")[0][0])],
  });
  shelf.close();
  writeFileSync(join(db.mediaDirectory, "moon.png"), "image");
  return { profile, root, path, base };
}

test("a resumed migration preserves the backup, identity and review history through a fresh join", async (t) => {
  const { profile, root, base } = fixture(t);
  const before = await tree(profile);
  await beginMigration(profile, root, url, "local");
  // A previous process finished the backup, then died before enrollment.
  await tree(profile, join(root, "backup"));
  const report = await resumeMigration(root);
  assert.equal(report.reviews, 1);
  assert.equal(report.sets, 1);
  assert.equal(report.media, 1);
  assert.equal(report.unsentMedia, 1);
  assert(report.unsent > 0);
  assert(!existsSync(join(root, "pair")));
  await assert.rejects(resumeMigration(root, "0".repeat(64)), /exact reviewed/);
  assert.deepEqual(await resumeMigration(root), report);
  await resumeMigration(root, report.seal);
  assert.equal(await tree(profile), before);
  assert.equal(await tree(join(root, "backup")), before);
  await assert.rejects(resumeMigration(root, report.seal), /already published/);
  const pair = join(root, "pair");
  const invite = JSON.parse(readFileSync(join(pair, "join.orbit"), "utf8"));
  const relay = await startRelay([], join(pair, "relay"));
  t.after(relay.close);
  const other = join(base, "other");
  await joinReplica({ ...invite, url: relay.url }, other);
  using db = openCollection(join(other, "collection.anki2"));
  assert.deepEqual(db.query("SELECT ease FROM revlog"), [[4]]);
  assert.equal(readFileSync(join(db.mediaDirectory, "moon.png"), "utf8"), "image");
  assert.deepEqual(db.query("SELECT name FROM orbit_sets"), [["Stars"]]);
});

test("a new local grade after review blocks cutover", async (t) => {
  const { profile, root, path } = fixture(t);
  await beginMigration(profile, root, url, "local");
  const { seal } = await resumeMigration(root);
  {
    using db = openCollection(path);
    grade(db, "good");
  }
  await assert.rejects(resumeMigration(root, seal), /Profile changed/);
  assert(!existsSync(join(root, "pair")));
});

test("a damaged staged seed or backup cannot be published", async (t) => {
  const { profile, root } = fixture(t);
  await beginMigration(profile, root, url, "local");
  const { seal } = await resumeMigration(root);
  const staged = join(root, "candidate");
  const invite = JSON.parse(readFileSync(join(staged, "join.orbit"), "utf8"));
  writeFileSync(join(staged, "relay", "objects", invite.manifest), "broken");
  await assert.rejects(resumeMigration(root, seal), /corrupt local seed/);
  writeFileSync(join(root, "backup", "collection.media", "moon.png"), "broken");
  await assert.rejects(resumeMigration(root, seal), /backup failed/);
  assert(!existsSync(join(root, "pair")));
});

test(
  "final Anki status must be clean, including immediately before publication",
  { skip: skipStockAnki },
  async (t) => {
    const { base, path, root, profile } = fixture(t);
    const { endpoint } = await originalRemote(t, base, path);
    const prefs = syncProfile(path, "old");
    {
      using db = openCollection(path);
      const { hkey } = await db.invokeAsync<{ hkey: string }>("SyncLogin", {
        username: "fixture",
        password: "disposable",
        endpoint,
      });
      prefs.write({ ...prefs.read(), hkey, endpoint, account: "fixture" });
    }
    await beginMigration(profile, root, url, "after-sync");
    const report = await resumeMigration(root);
    await resumeMigration(root, report.seal);
    assert(!existsSync(join(root, "pair", "mac", "User 1", ".orbit-sync.json")));
    assert.equal(report.unsentMedia, 0);
    // Another Anki device updates the old remote between review and
    // cutover. The local files remain byte-identical in this scenario.
    const stale = join(base, "stale");
    await beginMigration(profile, stale, url, "after-sync");
    const prepared = await resumeMigration(stale);
    const remote = join(base, "other-device");
    await tree(profile, remote);
    const copy = join(remote, "collection.anki2");
    {
      using db = openCollection(copy);
      grade(db, "good");
    }
    runStockAnki(join(import.meta.dirname, "rollback-remote.py"), ["upload", endpoint, copy], null);
    await assert.rejects(resumeMigration(stale, prepared.seal), /Finish Anki sync/);
    assert(!existsSync(join(stale, "pair")));
    const file = join(profile, "collection.media", "moon.png");
    writeFileSync(file, "changed since last sync");
    const changed = join(base, "media");
    await beginMigration(profile, changed, url, "after-sync");
    await assert.rejects(resumeMigration(changed), /Finish Anki media sync/);
    writeFileSync(file, "image");
    {
      using db = openCollection(path);
      db.query("UPDATE col SET ls=0,scm=scm+1");
    }
    const other = join(base, "dirty");
    await beginMigration(profile, other, url, "after-sync");
    await assert.rejects(resumeMigration(other), /Finish Anki sync/);
    assert(!existsSync(join(other, "pair")));
  },
);

test("a stopped CLI resumes in a new process and requires the reviewed identity", async (t) => {
  const { profile, root } = fixture(t);
  const cli = join(import.meta.dirname, "..", "migrate.ts");
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  run("prepare", profile, root, url, "--use-local");
  const review = JSON.parse(readFileSync(join(root, "verified.json"), "utf8"));
  const owner = join(root, "candidate", "owner.json");
  const keys = readFileSync(owner);
  assert(run("resume", root).includes(review.seal));
  assert.deepEqual(readFileSync(owner), keys);
  run("commit", root, review.seal);
  assert.deepEqual(readFileSync(join(root, "pair", "owner.json")), keys);
  assert.equal(await tree(join(root, "backup")), await tree(profile));
});
