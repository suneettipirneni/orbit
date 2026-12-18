import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { maintenanceCommands } from "../../../packages/collection/src/native/maintenance/index.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { mediaJobs } from "../../../packages/collection/src/native/orbit-media-jobs.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";

// A media check is a writer. A rename can change both the filesystem
// and a note, which travel through independent journals.
//
//   star*.png --> star-<hash>.png   (the intended image)
//   star.png  --> star.png          (different image, already exists)
//
// Dropping the star before retry can silently bind the card to the
// wrong picture. Verify the bytes the other device would actually show.
test("failed media repair retries the same note and image across a filename collision", async (t) => {
  const group = fixture(t);
  const { db, peer, audit, owner } = await auditPair(group);
  const maintenance = maintenanceCommands(db);
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = '<img src="star*.png">';
  await audit(() => db.invoke("UpdateNotes", { notes: [note] }));
  const path = (name: string) => join(db.mediaDirectory, name);
  writeFileSync(path("star.png"), "other image");
  writeFileSync(path("star*.png"), "intended image");
  const before = snapshot(db);
  db.query(
    "CREATE TEMP TRIGGER stop_check BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => maintenance.mediaCheck(), /disk full/);
  db.query("DROP TRIGGER stop_check");
  assert.deepEqual(snapshot(db), before);
  assert.equal(owner.status().pending, 0);
  assert.equal(readFileSync(path("star*.png"), "utf8"), "intended image");
  await audit(() => assert.deepEqual(maintenance.mediaCheck().missing, []));
  const html = peer.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1];
  const match = html.match(/^<img src="(star-[a-z0-9]+\.png)">$/);
  assert(match, html);
  assert(!existsSync(path("star*.png")));
  const sender = openOrbitMedia(
    db.mediaDirectory,
    group.config,
    mediaJobs(db, async (fn) => fn()),
  );
  const receiver = openOrbitMedia(peer.db.mediaDirectory, group.configFor(group.phone));
  group.cleanup.push(
    () => sender.close(),
    () => receiver.close(),
  );
  await exchange(sender, receiver);
  const remote = (name: string) => join(peer.db.mediaDirectory, name);
  assert.equal(readFileSync(remote(match[1]), "utf8"), "intended image");
  assert.equal(readFileSync(remote("star.png"), "utf8"), "other image");
  const { unused } = maintenance.mediaCheck();
  assert.deepEqual(
    unused.map((file) => file.name),
    ["star.png"],
  );
  maintenance.trashUnused({ ids: [unused[0].id] });
  await exchange(sender, receiver);
  assert(!existsSync(remote("star.png")));
  assert.equal(readFileSync(remote(match[1]), "utf8"), "intended image");
  maintenance.restoreMediaTrash();
  await exchange(sender, receiver);
  assert.equal(readFileSync(remote("star.png"), "utf8"), "other image");
  assert.deepEqual(snapshot(peer.db), snapshot(db));
});

// A successful inner call can still be rolled back by its caller.
// Reopening the collection after rollback also discards every in-memory
// rename hint. The old filename alone must suffice to retry the repair.
test("rolling back an outer transaction leaves a media repair retryable after restart", async (t) => {
  const group = fixture(t);
  const author = group.connect(group.mac);
  const { db } = author;
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "[sound:sky^.mp3]";
  db.invoke("UpdateNotes", { notes: [note] });
  const old = join(db.mediaDirectory, "sky^.mp3");
  writeFileSync(old, "recording");
  const before = snapshot(db);
  const pending = author.status().pending;
  db.query("BEGIN");
  try {
    maintenanceCommands(db).mediaCheck();
    assert.equal(db.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1], "[sound:sky.mp3]");
    assert.equal(author.status().pending, pending + 1);
  } finally {
    db.query("ROLLBACK");
  }
  db.close();
  const reopened = group.connect(group.mac);
  assert.deepEqual(snapshot(reopened.db), before);
  assert.equal(reopened.status().pending, pending);
  assert.equal(readFileSync(old, "utf8"), "recording");
  maintenanceCommands(reopened.db).mediaCheck();
  assert(!existsSync(old));
  assert.equal(readFileSync(join(reopened.db.mediaDirectory, "sky.mp3"), "utf8"), "recording");
  assert.equal(reopened.status().pending, pending + 1);
});

async function exchange(...devices: ReturnType<typeof openOrbitMedia>[]) {
  for (const device of devices) {
    for (let i = 0; ; i++) {
      assert(i < 12, "media transfer did not settle");
      const state = await device.step(false);
      assert.equal(state.conflicts, 0);
      if (!state.pending && !state.more) break;
    }
  }
}

test("a formula generated while displaying a card travels through media alone", async (t) => {
  const group = fixture(t);
  const { db, peer, owner } = await auditPair(group);
  const before = snapshot(db);
  // The renderer asks Anki for the cache key. Stand in for the external
  // TeX compiler only. The filename, file write and transfer are real.
  const {
    latex: [formula],
  } = db.invoke<{ latex: { filename: string }[] }>("ExtractLatex", {
    text: "[latex]x[/latex]",
    svg: false,
    expandClozes: false,
  });
  const image = Buffer.from("generated image");
  const render = () =>
    db.invoke<{ val: string }>("AddMediaFile", {
      desiredName: formula.filename,
      data: image.toString("base64"),
    }).val;
  const sender = openOrbitMedia(db.mediaDirectory, group.config);
  const receiver = openOrbitMedia(peer.db.mediaDirectory, group.configFor(group.phone));
  group.cleanup.push(
    () => sender.close(),
    () => receiver.close(),
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(render(), formula.filename);
    await exchange(sender, receiver);
    assert.deepEqual(readFileSync(join(peer.db.mediaDirectory, formula.filename)), image);
    assert.deepEqual(snapshot(db), before);
    assert.equal(owner.status().pending, 0);
  }
});

test("paired media repair changes only the URL path when a filename is normalized", async (t) => {
  const { db, peer, audit } = await auditPair(fixture(t));
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  const url = "red%20star%2A.png?zoom=2&amp;lang=en#detail";
  note.fields[1] = `<img alt="${url}" src="${url}">`;
  await audit(() => db.invoke("UpdateNotes", { notes: [note] }));
  writeFileSync(join(db.mediaDirectory, "red star*.png"), "image");
  const tools = maintenanceCommands(db);
  await audit(() => assert.deepEqual(tools.mediaCheck().missing, []));
  const expected = `<img alt="${url}" src="red%20star.png?zoom=2&amp;lang=en#detail">`;
  for (const core of [db, peer.db])
    assert.equal(core.invoke<{ fields: string[] }>("GetNote", { nid }).fields[1], expected);
  assert.equal(readFileSync(join(db.mediaDirectory, "red star.png"), "utf8"), "image");
  assert.deepEqual(tools.mediaCheck().unused, []);
});
