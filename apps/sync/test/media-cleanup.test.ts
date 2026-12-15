import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { maintenanceCommands } from "../../../packages/collection/src/native/maintenance/index.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

function edit(db: CoreCollection, text: string) {
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = text;
  db.invoke("UpdateNotes", { notes: [note] });
}

test("a new conflict protects an attachment even after cleanup preview and restart", async (t) => {
  const group = fixture(t);
  const { owner, peer, db } = await auditPair(group);
  const path = join(db.mediaDirectory, "voice.mp3");
  const spare = join(db.mediaDirectory, "unused.mp3");
  writeFileSync(path, "recording");
  writeFileSync(spare, "unused");
  const preview = maintenanceCommands(db).mediaCheck();
  assert.equal(preview.unused.length, 2);

  // Only the Mac has the file. The phone's note arrives as a losing
  // edit, so the Mac never references it in a live note or upload job.
  edit(db, "Mac");
  edit(peer.db, "Phone [sound:voice.mp3]");
  await checkReplicas([owner, peer], 1);
  db.close();
  const reopened = group.connect(group.mac);
  const tools = maintenanceCommands(reopened.db);
  assert.throws(
    () => tools.trashUnused({ ids: preview.unused.map((file) => file.id) }),
    /now in use/,
  );
  assert(existsSync(spare), "a rejected selection must not trash the other files");
  const current = tools.mediaCheck();
  assert.equal(current.retained, 1);
  assert.deepEqual(
    current.unused.map((file) => file.name),
    ["unused.mp3"],
  );
  tools.trashUnused({ ids: [current.unused[0].id] });
  assert(!existsSync(spare));
  const [entry] = reopened.inspect(null).entries;
  assert(entry.canRestore);
  reopened.resolve({ ...entry, choice: "restore" });
  await checkReplicas([reopened, peer], 0);
  assert.match(
    String(reopened.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1")[0][0]),
    /Phone \[sound:voice.mp3\]/,
  );
  assert.equal(readFileSync(path, "utf8"), "recording");
});

test("an intermediate offline edit protects a late image until replay", async (t) => {
  const { db, owner, peer } = await auditPair(fixture(t));
  edit(db, '<img src="A&amp;B.png">');
  edit(db, "Newer draft");
  // Neither the current note nor its last confirmed value contains the
  // image. Download it after both edits so no media job can mask a bug.
  writeFileSync(join(db.mediaDirectory, "a&b.png"), "image");
  assert.deepEqual(db.query("SELECT name FROM orbit_media_jobs"), []);
  const tools = maintenanceCommands(db);
  assert.equal(tools.mediaCheck().retained, 1);
  assert.equal(owner.status().pending, 2);
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["a&b.png"],
  );
});

test("an attachment awaiting handoff stays protected after note replay", async (t) => {
  const { db, owner, peer } = await auditPair(fixture(t));
  writeFileSync(join(db.mediaDirectory, "draft.jpg"), "image");
  edit(db, '<img src="draft.jpg">');
  edit(db, "Revised");
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(db.query("SELECT name FROM orbit_media_jobs"), [["draft.jpg"]]);
  assert.equal(maintenanceCommands(db).mediaCheck().retained, 1);
});

test("partial or unreadable packets cannot authorize cleanup", async (t) => {
  const { db } = await auditPair(fixture(t));
  const path = join(db.mediaDirectory, "preview.jpg");
  writeFileSync(path, "image");
  const tools = maintenanceCommands(db);
  const [{ id }] = tools.mediaCheck().unused;
  db.query("INSERT INTO orbit_fragments VALUES('partial',0,2,'first')");
  assert.equal(tools.mediaCheck().awaitingReplay, true);
  assert.throws(() => tools.trashUnused({ ids: [id] }), /now in use/);
  db.query("DELETE FROM orbit_fragments");
  edit(db, "pending");
  db.query("UPDATE orbit_outbox SET body='damaged'");
  assert.throws(() => tools.trashUnused({ ids: [id] }), /Orbit Sync/);
  assert.equal(readFileSync(path, "utf8"), "image");
});
