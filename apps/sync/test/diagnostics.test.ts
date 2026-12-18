import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { openMediaJournal } from "../../../packages/anki-core/src/index.ts";
import { diagnose } from "../diagnose.ts";
import { inspectService } from "../service.ts";
import { fixture, grade } from "./fixture.ts";
import { step } from "./deck-fixture.ts";

test("a report measures unsent and unapplied grades separately without reading credentials", async (t) => {
  const { mac, phone, owner, config, startRelay, connect } = fixture(t);
  config.url = owner.url = (await startRelay()).url;
  const remote = connect(phone);
  grade(remote.db, "easy");
  await step(remote);
  const local = connect(mac);
  grade(local.db, "good");
  local.db.invoke("RenameDeck", { deckId: 1, newName: "Private deck" });
  const before = local.pending();
  local.db.close();
  const path = join(mac, "collection.anki2");
  {
    using db = new DatabaseSync(path);
    // Age is measured from the first save. Editing another card or
    // restarting must not reset this to the age of the most recent edit.
    assert.equal(db.prepare("SELECT count(queued_at) AS n FROM orbit_outbox").get()?.n, 2);
    db.exec("UPDATE orbit_outbox SET queued_at=unixepoch()-86400 WHERE seq=1");
  }
  const report = await inspectService(owner);
  const sample = diagnose(mac, report);
  assert.equal(sample.collection.cursorLag, 1);
  assert.equal(sample.collection.pending, 2);
  assert(sample.collection.oldestAgeSeconds! >= 86400);
  assert.equal(diagnose(mac).collection.cursorLag, null);
  const file = join(mac, "report.json");
  writeFileSync(file, JSON.stringify(report));
  const cli = fileURLToPath(new URL("../diagnose.ts", import.meta.url));
  const run = () => promisify(execFile)(process.execPath, [cli, mac, file]);
  writeFileSync(join(mac, "orbit-sync.json"), "unreadable secret");
  const { stdout, stderr } = await run();
  assert.equal(stderr, "");
  const result = JSON.parse(stdout);
  assert.deepEqual(result, {
    collection: {
      cursor: 0,
      pending: 2,
      cursorLag: 1,
      oldestAgeSeconds: result.collection.oldestAgeSeconds,
    },
    media: null,
    savedFiles: { pending: 0, oldestAgeSeconds: null },
  });
  assert(Number.isSafeInteger(result.collection.oldestAgeSeconds));
  writeFileSync(file, "private broken report");
  await assert.rejects(run(), (error: { stdout: string; stderr: string }) => {
    assert.equal(error.stdout, "");
    assert.equal(
      error.stderr,
      "Cannot read sync counters. Check the paired profile and service report.\n",
    );
    return true;
  });
  const reopened = connect(mac);
  assert.deepEqual(reopened.pending(), before);
  await step(reopened);
  assert.equal(diagnose(mac).collection.pending, 0);
  assert.equal(diagnose(mac).collection.oldestAgeSeconds, null);
});

test("saved files keep their age through sealing and a lost handoff acknowledgement", async (t) => {
  const { mac, connect, config } = fixture(t);
  const { db } = connect(mac);
  writeFileSync(join(db.mediaDirectory, "private.wav"), Buffer.alloc(400000, 25));
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "Secret [sound:private.wav]";
  db.invoke("UpdateNotes", { notes: [note] });
  assert.equal(diagnose(mac).savedFiles.pending, 1);
  assert.notEqual(diagnose(mac).savedFiles.oldestAgeSeconds, null);
  db.query("UPDATE orbit_media_jobs SET queued_at=unixepoch()-3600");
  const batch = db.invoke<{ jobs: unknown[] }>("OrbitSync", { action: "mediaJobs" });
  const journal = openMediaJournal(db.mediaDirectory, config.key);
  const { ids } = await journal<{ ids: string[] }>("stage", batch);
  const during = diagnose(mac);
  assert.equal(during.savedFiles.pending, 1);
  assert.equal(during.media?.pending, 4);
  assert.equal(during.media?.oldestAgeSeconds, during.savedFiles.oldestAgeSeconds);
  assert(during.media!.oldestAgeSeconds! >= 3600);
  assert(!JSON.stringify(during).includes("private"));
  await journal("stage", batch);
  db.invoke("OrbitSync", { action: "finishMediaJobs", ids });
  const after = diagnose(mac);
  assert.equal(after.savedFiles.pending, 0);
  assert.equal(after.media?.pending, 4);
  assert(after.media!.oldestAgeSeconds! >= 3600);
});

test("older unclocked queues migrate without rewriting a sealed packet or guessing its age", (t) => {
  const { mac, connect } = fixture(t);
  const writer = connect(mac);
  grade(writer.db, "good");
  const original = writer.pending();
  // ALTER rebuilds the schema and needs Anki's custom unicase collation.
  // Use the actual native connection to reproduce the older table layout.
  writer.db.query("ALTER TABLE orbit_outbox DROP COLUMN queued_at");
  writer.db.query("ALTER TABLE orbit_media_jobs DROP COLUMN queued_at");
  writer.db.close();
  assert.equal(diagnose(mac).collection.oldestAgeSeconds, null);
  const reopened = connect(mac);
  assert.deepEqual(reopened.pending(), original);
  grade(reopened.db, "easy");
  assert.equal(diagnose(mac).collection.pending, 2);
  assert.equal(diagnose(mac).collection.oldestAgeSeconds, null);
  assert.deepEqual(reopened.db.query("SELECT count(queued_at) FROM orbit_outbox"), [[1]]);
});
