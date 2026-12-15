import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import type { Model } from "../../../packages/collection/src/native/editor/model.ts";
import { maintenanceCommands } from "../../../packages/collection/src/native/maintenance/index.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

function changePreview(db: CoreCollection, name: string, html: string) {
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: name });
  const model = db.invoke<Model>("GetNotetype", { ntid });
  const side = model.templates[0].config;
  side.qFormatBrowser = side.qFormat + html;
  db.invoke("UpdateNotetype", model);
}

const script = '<ScRiPt>new Audio(["voice", "mp3"].join(".")).play()</ScRiPt>';

test("custom scripts invalidate a cleanup preview even on the stock image occlusion model", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-script-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const tools = maintenanceCommands(db);
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  changePreview(db, "Image Occlusion", "<code>&lt;script&gt;</code>");
  const [{ id }] = tools.mediaCheck().unused;
  changePreview(db, "Image Occlusion", script);
  const report = tools.mediaCheck();
  assert.deepEqual(report.unused, []);
  assert.equal(report.scriptedMedia, true);
  assert.throws(() => tools.trashUnused({ ids: [id] }), /now in use/);
});

test("an offline handler holds cleanup only until the edit has replayed", async (t) => {
  const { db, owner, peer } = await auditPair(fixture(t));
  const tools = maintenanceCommands(db);
  changePreview(db, "Basic", `<button onClick="new Audio('voice'+'.mp3')">Play</button>`);
  changePreview(db, "Basic", "<b>Done</b>");
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  assert.deepEqual(tools.mediaCheck().unused, []);
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["voice.mp3"],
  );
});

test("a script in a competing note keeps late media safe after restart", async (t) => {
  const group = fixture(t);
  const { db, owner, peer } = await auditPair(group);
  for (const [copy, text] of [
    [db, "Earth"],
    [peer.db, script],
  ] as const) {
    const [[nid]] = copy.query("SELECT min(id) FROM notes");
    const note = copy.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[0] = text;
    copy.invoke("UpdateNotes", { notes: [note] });
  }
  await checkReplicas([owner, peer], 1);
  db.close();
  const reopened = group.connect(group.mac);
  writeFileSync(join(reopened.db.mediaDirectory, "voice.mp3"), "audio");
  assert.deepEqual(maintenanceCommands(reopened.db).mediaCheck().unused, []);
});

test("a local note can run code from an attribute in a separate field", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-local-script-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Earth<!--", '<a href="javascript&#58;play()">Play</a>'];
  db.invoke("AddNote", { note, deckId: "1" });
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  const report = maintenanceCommands(db).mediaCheck();
  assert.equal(report.scriptedMedia, true);
  assert.deepEqual(report.unused, []);
});

test("a script split across fields invalidates an earlier cleanup preview", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-script-fields-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const tools = maintenanceCommands(db);
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  // Basic already displays Front. Append Back with no separator.
  changePreview(db, "Basic", "{{Back}}");
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  const [{ id }] = tools.mediaCheck().unused;
  // No field contains a complete start tag. The browser receives one
  // only after expanding the two neighboring replacements.
  note.fields = ["<ScR", 'iPt>new Audio("voice" + ".mp3").play()</script>'];
  db.invoke("AddNote", { note, deckId: "1" });
  assert.equal(tools.mediaCheck().scriptedMedia, true);
  assert.throws(() => tools.trashUnused({ ids: [id] }), /now in use/);
});

test("templates can assemble script tags, events and URL schemes from plain fields", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-script-template-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const tools = maintenanceCommands(db);
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  for (const markup of [
    "<scr{{text:Back}}>play()</script>",
    "<{{Back}}>play()</script>",
    '<button o{{Back}}="play()">Play</button>',
    '<a href="jAvA{{Back}}:play()">Play</a>',
    '<iframe src="{{Back}}"></iframe>',
    '<a href="jAvA&#9;script:play()">Play</a>',
  ]) {
    changePreview(db, "Basic", markup);
    assert.equal(tools.mediaCheck().scriptedMedia, true, markup);
  }
  changePreview(db, "Basic", '<span class="{{Back}}">2 < 3 &lt;script&gt;</span>');
  assert.equal(tools.mediaCheck().unused.length, 1);
});

test("an unfinished tag in a queued note holds cleanup only until replay", async (t) => {
  const { db, owner, peer } = await auditPair(fixture(t));
  changePreview(db, "Basic", "{{Back}}");
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  const original = note.fields;
  // The closing quote and tag end come from the next field. No literal
  // filename exists in either field for the normal media check to find.
  note.fields = ['<button title="play', '" onclick="play()">Listen</button>'];
  db.invoke("UpdateNotes", { notes: [note] });
  note.fields = original;
  db.invoke("UpdateNotes", { notes: [note] });
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  const tools = maintenanceCommands(db);
  assert.equal(tools.mediaCheck().scriptedMedia, true);
  assert.deepEqual(tools.mediaCheck().unused, []);
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["voice.mp3"],
  );
});
