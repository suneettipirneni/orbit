import { exchange } from "./exchange-media.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki.js";
import { writeDeckPackage } from "@orbit/anki.js/node";
import { contentMediaFilename } from "../../../packages/anki.js/src/node/media-filename.ts";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { noteImage } from "../../api/src/note-image.ts";
import { storeAttachment } from "../../api/src/media-addition.ts";
import { fixture } from "./fixture.ts";

// The editors only know their own directory. Both can be empty at the
// same moment, and neither device can consult the relay before saving.
// Exercise the same public calls that return the references to the editor.
async function attach(folder: string, label: string) {
  const engine = startWorkspaceEngine({
    databasePath: join(folder, "collection.anki2"),
    profile: label,
  });
  try {
    const image = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(label)]);
    const sound = Buffer.from("recording " + label);
    const uploaded = await noteImage(engine.call, {
      name: "chart.png",
      data: image.toString("base64"),
    });
    assert("name" in uploaded);
    const picture = uploaded.name;
    const { name: audio } = await storeAttachment(engine.call, "voice.mp3", [sound], 1024);
    return {
      image,
      sound,
      picture,
      audio,
      html: '<img src="' + picture + '">[sound:' + audio + "]",
    };
  } finally {
    engine.close();
    await engine.closed;
  }
}

test("offline attachments with identical input names retain the bytes each note selected", async (t) => {
  const group = fixture(t);
  const folders = [group.mac, group.phone];
  const saved = await Promise.all(folders.map((folder, i) => attach(folder, "author" + i)));
  assert.notEqual(saved[0].picture, saved[1].picture);
  assert.notEqual(saved[0].audio, saved[1].audio);
  // Save to independent notes while offline. Restart both authors with
  // pending edits before the relay exists, then exchange in opposite orders.
  for (const [i, folder] of folders.entries()) {
    const { db } = group.connect(folder);
    const [[nid]] = db.query("SELECT id FROM notes ORDER BY id LIMIT 1 OFFSET ?", [i]);
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[1] = saved[i].html;
    db.invoke("UpdateNotes", { notes: [note] });
    db.close();
  }
  const peers = await exchange(group);
  for (const { db } of peers) {
    const notes = db.query("SELECT id FROM notes ORDER BY id LIMIT 2");
    for (const [i, [nid]] of notes.entries()) {
      const { fields } = db.invoke<{ fields: string[] }>("GetNote", { nid });
      assert.equal(fields[1], saved[i].html);
      assert.deepEqual(readFileSync(join(db.mediaDirectory, saved[i].picture)), saved[i].image);
      assert.deepEqual(readFileSync(join(db.mediaDirectory, saved[i].audio)), saved[i].sound);
    }
  }
});

interface Model {
  /** Configuration supplied by the collection. */
  config: { css: string };
  /** Templates included in this model. */
  templates: { config: { qFormat: string; aFormat: string; qFormatBrowser: string } }[];
}

// Use a different file for each syntax. Sharing a file between CSS and
// the template could mask a missing import if only one side marked it used.
function resources(label: string) {
  return [
    "_Logo.PNG",
    "_Font.woff",
    "_Voice.mp3",
    "_Preview.jpg",
    "_helper.js",
    "_cue.ogg",
    "_preview.js",
  ].map((original) => {
    const bytes = Buffer.from(original + " for " + label);
    const name = contentMediaFilename(original, createHash("sha256").update(bytes).digest("hex"));
    return { original, name, bytes };
  });
}

// The two source decks ship byte-identical stylesheets. Only the leaf
// differs. An importer hashing CSS before resolving the leaf would put
// both themes under one name, causing a collision after the first sync.
function styles(label: string, linked: boolean) {
  const files = new Map<string, Buffer>();
  function asset(original: string, text: string) {
    const bytes = Buffer.from(text);
    const name = linked
      ? contentMediaFilename(original, createHash("sha256").update(bytes).digest("hex"))
      : original;
    files.set(name, bytes);
    return name;
  }
  const tile = asset("_Tile.png", "image for " + label);
  const theme = asset("_Theme.css", ".card { background: url(" + tile + ") }");
  const main = asset("_Main.css", `@import "${theme}"; .extra { background: url('${tile}') }`);
  return { files, prefix: `@import '${main}'; ` };
}

function verifyTemplate(db: ReturnType<typeof openCollection>, label: string, linked: boolean) {
  const [[ntid]] = db.query("SELECT mid FROM notes WHERE sfld=?", [label]);
  const model = db.invoke<Model>("GetNotetype", { ntid });
  const [logo, font, voice, preview, helper, cue, browserScript] = resources(label).map((asset) => {
    const file = linked ? asset.name : asset.original;
    assert.deepEqual(readFileSync(join(db.mediaDirectory, file)), asset.bytes);
    return file;
  });
  const side = model.templates[0].config;
  assert.equal(side.qFormat, `{{Front}} _Logo.PNG <img src="${logo}">`);
  // A URL suffix belongs to the template. Only the path identifies
  // archive bytes. Keep literal script references and captions distinct.
  assert.equal(
    side.aFormat,
    `{{Back}}[sound:${voice}]<script src="${helper}?v=2&amp;lang=en#boot"></script><script>new Audio('${cue}')</script> _helper.js`,
  );
  assert.equal(
    side.qFormatBrowser,
    `{{Front}}<img src=${preview}><script src=${browserScript}#preview></script>`,
  );
  const { files, prefix } = styles(label, linked);
  for (const [name, bytes] of files)
    assert.deepEqual(readFileSync(join(db.mediaDirectory, name)), bytes);
  assert.equal(model.config.css, prefix + `@font-face {font-family: Orbit; src: url('${font}')}`);
}

async function deck(folder: string, label: string, legacy: boolean, cycle = false) {
  const databasePath = join(folder, "source", "collection.anki2");
  const outputPath = join(folder, "example.apkg");
  const image = Buffer.from("chart of " + label);
  const original = "Chart.PNG";
  const name = contentMediaFilename(original, createHash("sha256").update(image).digest("hex"));
  let mediaDirectory: string;
  {
    using db = openCollection(databasePath, { create: true });
    mediaDirectory = db.mediaDirectory;
    writeFileSync(join(mediaDirectory, original), image);
    const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    for (const asset of resources(label))
      writeFileSync(join(mediaDirectory, asset.original), asset.bytes);
    const model = db.invoke<Model>("GetNotetype", { ntid });
    const side = model.templates[0].config;
    side.qFormat = '{{Front}} _Logo.PNG <img src="_Logo.PNG">';
    side.aFormat = `{{Back}}[sound:_Voice.mp3]<script src="_helper.js?v=2&amp;lang=en#boot"></script><script>new Audio('_cue.ogg')</script> _helper.js`;
    side.qFormatBrowser =
      "{{Front}}<img src=_Preview.jpg><script src=_preview.js#preview></script>";
    const { files, prefix } = styles(label, false);
    if (cycle) files.set("_Theme.css", Buffer.from("@import '_Main.css';"));
    for (const [name, bytes] of files) writeFileSync(join(mediaDirectory, name), bytes);
    model.config.css = prefix + "@font-face {font-family: Orbit; src: url('_Font.woff')}";
    db.invoke("UpdateNotetype", model);
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [label, '<img src="' + original + '">'];
    db.invoke("AddNote", { note, deckId: 1 });
  }
  await writeDeckPackage({ databasePath, mediaDirectory, outputPath, legacy });
  return { label, name, image, original, packagePath: outputPath };
}

test("offline legacy and compressed deck imports preserve field and template assets after exchange", async (t) => {
  const group = fixture(t);
  const saved = [];
  for (const folder of [group.mac, group.phone]) {
    const legacy = folder === group.mac;
    const item = await deck(folder, legacy ? "rainfall" : "temperature", legacy);
    const { db } = group.connect(folder);
    db.invoke("ImportAnkiPackage", { packagePath: item.packagePath });
    const [[id, name]] = db.query(
      "SELECT t.id,t.name FROM notes n JOIN notetypes t ON n.mid=t.id WHERE n.sfld=?",
      [item.label],
    );
    db.close();
    saved.push({ ...item, typeId: id, typeName: name });
  }
  // Both packages also bring their own Basic type. The first accepted
  // type keeps its display name. The other must keep its ID so the card
  // continues to use its own fields and templates on both replicas.
  assert.equal(saved[0].typeName, saved[1].typeName);
  assert.notEqual(saved[0].typeId, saved[1].typeId);
  const peers = await exchange(group);
  for (const { db } of peers) {
    assert.deepEqual(
      db.query(
        "SELECT n.mid,t.name FROM notes n JOIN notetypes t ON n.mid=t.id WHERE n.sfld IN (?,?) ORDER BY n.sfld",
        saved.map((item) => item.label),
      ),
      [
        [saved[0].typeId, saved[0].typeName],
        [saved[1].typeId, saved[1].typeName + " (" + saved[1].typeId + ")"],
      ],
    );
    for (const { label, name, image } of saved) {
      verifyTemplate(db, label, true);
      assert.deepEqual(db.query("SELECT flds FROM notes WHERE sfld=?", [label]), [
        [label + '\x1f<img src="' + name + '">'],
      ]);
      assert.deepEqual(readFileSync(join(db.mediaDirectory, name)), image);
    }
  }

  // A fresh, unlinked collection has neither a media cache nor a relay
  // to disguise a missing file in the combined export.
  const { db } = peers[0];
  const { databasePath, mediaDirectory } = db;
  db.close();
  const outputPath = join(group.mac, "combined.apkg");
  await writeDeckPackage({ databasePath, mediaDirectory, outputPath, legacy: false });
  using offline = openCollection(join(group.mac, "offline", "collection.anki2"), { create: true });
  offline.invoke("ImportAnkiPackage", { packagePath: outputPath });
  for (const { label } of saved) verifyTemplate(offline, label, true);
});

test("local imports keep original names and paired imports protect externally replaced bytes", async (t) => {
  const group = fixture(t);
  const { packagePath, name, original, image, label } = await deck(group.mac, "altitude", false);
  using local = openCollection(join(group.mac, "local", "collection.anki2"), { create: true });
  local.invoke("ImportAnkiPackage", { packagePath });
  verifyTemplate(local, label, false);
  assert.deepEqual(readFileSync(join(local.mediaDirectory, original)), image);
  const { db } = group.connect(group.mac);
  const target = join(db.mediaDirectory, name);
  writeFileSync(target, "replacement");
  assert.throws(
    () => db.invoke("ImportAnkiPackage", { packagePath }),
    /does not match its content name/,
  );
  assert.equal(readFileSync(target, "utf8"), "replacement");
  assert.deepEqual(db.query("SELECT id FROM notes WHERE sfld=?", [label]), []);
});

test("re-exporting a linked deck keeps each template asset under one stable name", async (t) => {
  const group = fixture(t);
  const { packagePath, label } = await deck(group.mac, "humidity", true);
  const { db } = group.connect(group.mac);
  db.invoke("ImportAnkiPackage", { packagePath });
  verifyTemplate(db, label, true);
  const { databasePath, mediaDirectory } = db;
  db.close();

  // Import the exported archive directly on the second device. No relay
  // should have a chance to fill in an asset the exporter left out.
  const outputPath = join(group.mac, "repacked.apkg");
  await writeDeckPackage({ databasePath, mediaDirectory, outputPath, legacy: false });
  const { db: copy } = group.connect(group.phone);
  copy.invoke("ImportAnkiPackage", { packagePath: outputPath });
  verifyTemplate(copy, label, true);
});

test("a circular stylesheet graph cannot leave a partially imported paired deck", async (t) => {
  const group = fixture(t);
  const { packagePath, label } = await deck(group.mac, "cycle", false, true);
  const { db } = group.connect(group.mac);
  const before = db.query("SELECT id FROM notetypes ORDER BY id");
  assert.throws(
    () => db.invoke("ImportAnkiPackage", { packagePath }),
    /Circular stylesheet import/,
  );
  assert.deepEqual(db.query("SELECT id FROM notetypes ORDER BY id"), before);
  assert.deepEqual(db.query("SELECT id FROM notes WHERE sfld=?", [label]), []);
  assert.deepEqual(db.query("SELECT 1 FROM orbit_outbox"), []);
});

test("nested stylesheets share a size limit and failed export removes the partial archive", async (t) => {
  const group = fixture(t);
  await deck(group.mac, "size", false);
  const databasePath = join(group.mac, "source", "collection.anki2");
  const outputPath = join(group.mac, "oversized.apkg");
  let mediaDirectory: string;
  {
    using db = openCollection(databasePath);
    mediaDirectory = db.mediaDirectory;
  }
  // The imported child alone fits. Together with the parent it exceeds
  // the budget. A successful retry must be able to reuse the same path.
  writeFileSync(join(mediaDirectory, "_Theme.css"), Buffer.alloc(16 * 1024 * 1024, 32));
  await assert.rejects(
    writeDeckPackage({ databasePath, mediaDirectory, outputPath }),
    /stylesheets exceed 16 MiB/,
  );
  writeFileSync(join(mediaDirectory, "_Theme.css"), ".card {color: navy}");
  await writeDeckPackage({ databasePath, mediaDirectory, outputPath });
  assert(readFileSync(outputPath).length);
});

for (const legacy of [true, false]) {
  test(`paired imports preserve URL suffixes and literal sound names (legacy=${legacy})`, async (t) => {
    const group = fixture(t);
    const databasePath = join(group.mac, "urls", "collection.anki2");
    const outputPath = join(group.mac, "urls.apkg");
    const url = "night%20sky.png?size=2&amp;format=png#view";
    const image = "night sky.png";
    const sound = "voice%20memo.mp3";
    const bytes = (name: string) => Buffer.from("data for " + name);
    const linked = (name: string) =>
      contentMediaFilename(name, createHash("sha256").update(bytes(name)).digest("hex"));
    let mediaDirectory: string;
    {
      using source = openCollection(databasePath, { create: true });
      mediaDirectory = source.mediaDirectory;
      for (const name of [image, sound, "voice memo.mp3"])
        writeFileSync(join(mediaDirectory, name), bytes(name));
      const { ntid } = source.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
      const note = source.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = ["URL example", `[sound:${sound}] <img alt="${url}" src="${url}">`];
      source.invoke("AddNote", { note, deckId: 1 });
    }
    const summary = await writeDeckPackage({ databasePath, mediaDirectory, outputPath, legacy });
    assert.equal(summary.mediaFiles, 2);
    const { db } = group.connect(group.phone);
    db.invoke("ImportAnkiPackage", { packagePath: outputPath });
    const [[fields]] = db.query("SELECT flds FROM notes WHERE sfld='URL example'");
    const target = encodeURIComponent(linked(image)) + "?size=2&amp;format=png#view";
    assert.equal(
      fields,
      `URL example\x1f[sound:${linked(sound)}] <img alt="${url}" src="${target}">`,
    );
    for (const name of [image, sound]) {
      assert.deepEqual(readFileSync(join(db.mediaDirectory, linked(name))), bytes(name));
    }
    assert.deepEqual(db.query("SELECT name FROM orbit_media_jobs ORDER BY name"), [
      [linked(image)],
      [linked(sound)],
    ]);
  });
}
