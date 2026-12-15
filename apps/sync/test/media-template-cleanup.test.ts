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

function template(db: CoreCollection, question: string, preview = "{{Back}}") {
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const model = db.invoke<Model>("GetNotetype", { ntid });
  const side = model.templates[0].config;
  side.qFormat = question;
  side.aFormatBrowser = preview;
  db.invoke("UpdateNotetype", model);
}

function stylesheet(db: CoreCollection, css: string) {
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const model = db.invoke<Model>("GetNotetype", { ntid });
  model.config.css = css;
  db.invoke("UpdateNotetype", model);
}

test("a local stylesheet invalidates cleanup previews for its images, fonts and imports", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-css-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const tools = maintenanceCommands(db);
  const files = ["theme.css", "moon map.png", "type.woff", "unused.png"];
  for (const name of files) writeFileSync(join(db.mediaDirectory, name), name);
  const before = tools.mediaCheck();
  assert.equal(before.unused.length, files.length);
  stylesheet(
    db,
    `@import "theme.css";
    /* url(unused.png) */
    @font-face { src: url(type.woff) }
    @media (min-width: 300px) { .card { background: URL('moon%20map.png?v=2#top') } }`,
  );
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["unused.png"],
  );
  assert.throws(
    () => tools.trashUnused({ ids: before.unused.map((file) => file.id) }),
    /now in use/,
  );
});

test("an incomplete CSS scan cannot authorize an earlier cleanup selection", async (t) => {
  const { db } = await auditPair(fixture(t));
  writeFileSync(join(db.mediaDirectory, "pending.png"), "image");
  const tools = maintenanceCommands(db);
  const [{ id }] = tools.mediaCheck().unused;
  const nested =
    "@media all {".repeat(40) + ".card {background: url(pending.png)}" + "}".repeat(40);
  stylesheet(db, nested);
  assert.throws(() => tools.trashUnused({ ids: [id] }), /Orbit Sync/);
});

test("an offline stylesheet protects late files until both edits replay", async (t) => {
  const { db, owner, peer } = await auditPair(fixture(t));
  stylesheet(db, ".card { background: url(map.png) }");
  stylesheet(db, ".card { color: red }");
  writeFileSync(join(db.mediaDirectory, "map.png"), "image");
  const tools = maintenanceCommands(db);
  assert.equal(tools.mediaCheck().retained, 1);
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["map.png"],
  );
});

test("a losing stylesheet still protects its background after restart", async (t) => {
  const group = fixture(t);
  const { db, owner, peer } = await auditPair(group);
  stylesheet(db, ".card { color: blue }");
  stylesheet(peer.db, ".card { background: url(sky.png) }");
  await checkReplicas([owner, peer], 1);
  db.close();
  const reopened = group.connect(group.mac);
  writeFileSync(join(reopened.db.mediaDirectory, "sky.png"), "image");
  assert.equal(maintenanceCommands(reopened.db).mediaCheck().retained, 1);
});

test("local cleanup protects templated pictures and browser audio even after preview", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-template-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const tools = maintenanceCommands(db);
  const files = ["map-Earth.png", "Voice-Earth.MP3", "map-Earth.jpg", "other.png"];
  for (const name of files) writeFileSync(join(db.mediaDirectory, name), name);
  const before = tools.mediaCheck();
  assert.equal(before.unused.length, 4);
  template(db, '<img src="map-{{Front}}.png">', "[sound:voice-{{Front}}.mp3]");
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["map-Earth.jpg", "other.png"],
  );
  assert.throws(
    () => tools.trashUnused({ ids: before.unused.map((file) => file.id) }),
    /now in use/,
  );
  template(db, '<img src="{{Front}}">');
  assert.equal(tools.mediaCheck().unused.length, 0);
});

test("a temporary offline template protects a late file until both edits replay", async (t) => {
  const { db, owner, peer } = await auditPair(fixture(t));
  template(db, '{{Front}}<img src="night%20{{text:Front}}.png?view=1">');
  template(db, "{{Front}}");
  writeFileSync(join(db.mediaDirectory, "night sky.png"), "image");
  const tools = maintenanceCommands(db);
  assert.equal(tools.mediaCheck().retained, 1);
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["night sky.png"],
  );
});

test("a competing template protects its static file after restart on the winning device", async (t) => {
  const group = fixture(t);
  const { db, owner, peer } = await auditPair(group);
  template(db, "<b>{{Front}}</b>");
  template(peer.db, '{{Front}}<img src="globe.png">');
  await checkReplicas([owner, peer], 1);
  db.close();
  const reopened = group.connect(group.mac);
  // The winning template never referenced this file, and neither
  // device had the bytes when the losing template was captured.
  writeFileSync(join(reopened.db.mediaDirectory, "globe.png"), "image");
  const report = maintenanceCommands(reopened.db).mediaCheck();
  assert.equal(report.retained, 1);
  assert.deepEqual(report.unused, []);
});

test("cleanup refuses to guess when a confirmed template is unreadable", async (t) => {
  const { db } = await auditPair(fixture(t));
  writeFileSync(join(db.mediaDirectory, "pending.png"), "image");
  const tools = maintenanceCommands(db);
  const [{ id }] = tools.mediaCheck().unused;
  template(db, "<strong>{{Front}}</strong>");
  db.query(
    "UPDATE orbit_shadow SET confirmed=json_set(confirmed,'$[5]','FF') WHERE kind='templates'",
  );
  assert.throws(() => tools.trashUnused({ ids: [id] }), /Orbit Sync/);
});

test("add-on filters invalidate a preview without blocking ordinary formatting", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-filter-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  const tools = maintenanceCommands(db);
  writeFileSync(join(db.mediaDirectory, "voice.mp3"), "audio");
  template(db, "{{text:Front}}", "{{tts en_US:Back}}<!-- {{audio:Front}} -->");
  const [{ id }] = tools.mediaCheck().unused;
  // An add-on on another device could expand Earth into [sound:voice.mp3].
  // No literal filename exists for a local file scan to discover.
  template(db, "{{Front}}", "{{#Back}}{{text:audio:Back}}{{/Back}}");
  assert.equal(tools.mediaCheck().scriptedMedia, true);
  assert.throws(() => tools.trashUnused({ ids: [id] }), /now in use/);
  template(db, "{{Front}}", "{{=<% %>=}}<%audio:Back%>");
  assert.deepEqual(tools.mediaCheck().unused, []);
});

test("an offline filter protects late files until its removal reaches the relay", async (t) => {
  const group = fixture(t);
  const { db, peer } = await auditPair(group);
  template(db, "{{illustrate:Front}}");
  template(db, "{{Front}}");
  db.close();
  const owner = group.connect(group.mac);
  writeFileSync(join(owner.db.mediaDirectory, "generated.png"), "image");
  const tools = maintenanceCommands(owner.db);
  assert.equal(tools.mediaCheck().scriptedMedia, true);
  assert.deepEqual(tools.mediaCheck().unused, []);
  await checkReplicas([owner, peer], 0);
  assert.deepEqual(
    tools.mediaCheck().unused.map((file) => file.name),
    ["generated.png"],
  );
});

test("legacy delimiters protect matching filenames without blocking unrelated files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "orbit-legacy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  using db = openCollection(join(dir, "collection.anki2"), { create: true });
  template(db, "{{Front}}", '{{=<% %>=}}<img src="map-<%text:Back%>.png">');
  for (const name of ["map-Earth.png", "other.png"])
    writeFileSync(join(db.mediaDirectory, name), name);
  assert.deepEqual(
    maintenanceCommands(db)
      .mediaCheck()
      .unused.map((file) => file.name),
    ["other.png"],
  );
});
