import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { writeDeckPackage } from "../../../packages/anki-renderer/src/node/package/write-deck.ts";
import type { Model } from "../../../packages/collection/src/native/editor/model.ts";
import { exchange } from "./exchange-media.ts";
import { fixture } from "./fixture.ts";

// Both publishers have a map named _map-Earth.png, with different bytes.
// A third map belongs to neither exported note and must stay private.
async function publish(folder: string, publisher: string, legacy: boolean) {
  const databasePath = join(folder, "source", "collection.anki2");
  const outputPath = join(folder, "maps.apkg");
  let mediaDirectory: string;
  const ids: number[] = [];
  {
    using db = openCollection(databasePath, { create: true });
    mediaDirectory = db.mediaDirectory;
    const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const model = db.invoke<Model>("GetNotetype", { ntid });
    const side = model.templates[0].config;
    side.qFormat = '{{Front}}<img src="_map-{{Back}}.png">';
    // The shorter stem overlaps _map-. A literal link to the same
    // Earth image must agree with the expanded question on both devices.
    side.aFormat = '{{Back}}<img src="_map-Earth.png"><img src="_map{{text:Back}}.png">';
    side.qFormatBrowser =
      '<img src="_preview-{{Front}}-{{#Back}}{{Back}}{{/Back}}{{^Back}}none{{/Back}}-small.png">';
    side.aFormatBrowser =
      "[sound:_voice-{{text:Back}}.mp3]{{^Back}}[sound:_hidden-{{Front}}.mp3]{{/Back}}";
    db.invoke("UpdateNotetype", model);
    writeFileSync(join(mediaDirectory, "_map-{{Back}}.png"), "not a rendered filename");
    // Both values occur, but never together on a single note. Combining
    // independent lists of field values would leak this third picture.
    writeFileSync(join(mediaDirectory, `_preview-${publisher}Earth-Mars-small.png`), "private");
    for (const planet of ["Earth", "Mars", "Private"]) {
      for (const name of ["_map-" + planet + ".png", "_voice-" + planet + ".mp3"])
        writeFileSync(join(mediaDirectory, name), publisher + name);
      writeFileSync(join(mediaDirectory, `_hidden-${publisher}${planet}.mp3`), "inactive");
      const preview = `_preview-${publisher}${planet}-${planet}-small.png`;
      writeFileSync(join(mediaDirectory, preview), publisher + preview);
      const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = [publisher + planet, planet];
      db.invoke("AddNote", { note, deckId: 1 });
    }
    for (const [id] of db.query("SELECT id FROM notes WHERE sfld NOT LIKE '%Private'"))
      ids.push(Number(id));
    assert.equal(ids.length, 2);
  }
  const result = await writeDeckPackage({
    databasePath,
    mediaDirectory,
    outputPath,
    legacy,
    selection: { mode: "notes", ids },
  });
  // Count the archive entries before any importer can discard extras.
  assert.equal(result.mediaFiles, 6, "two selected notes with three files each");
  return outputPath;
}

function check(db: CoreCollection, publisher: string) {
  const [[ntid]] = db.query("SELECT mid FROM notes WHERE sfld=?", [publisher + "Earth"]);
  const { config } = db.invoke<Model>("GetNotetype", { ntid }).templates[0];
  const image = /src="([^"]+)"/.exec(config.qFormat)![1];
  const audio = /sound:([^\]]+)/.exec(config.aFormatBrowser!)![1];
  const preview = /src="([^"]+)"/.exec(config.qFormatBrowser!)![1];
  const earth = image.replace("{{Back}}", "Earth");
  assert.equal(
    config.aFormat,
    `{{Back}}<img src="${earth}"><img src="${image.replace("-{{Back}}", "{{text:Back}}")}">`,
  );
  for (const planet of ["Earth", "Mars"]) {
    const read = (name: string) => readFileSync(join(db.mediaDirectory, name), "utf8");
    const resolved = preview
      .replace("{{Front}}", publisher + planet)
      .replace("{{#Back}}{{Back}}{{/Back}}{{^Back}}none{{/Back}}", planet);
    assert.equal(read(resolved), publisher + `_preview-${publisher}${planet}-${planet}-small.png`);
    assert.equal(read(image.replace("{{Back}}", planet)), publisher + "_map-" + planet + ".png");
    assert.equal(
      read(audio.replace("{{text:Back}}", planet)),
      publisher + "_voice-" + planet + ".mp3",
    );
  }
  assert(
    !readdirSync(db.mediaDirectory).some(
      (name) =>
        name.includes("Earth-Mars") ||
        name.includes("_hidden-") ||
        name.includes("Private") ||
        name.includes("{{"),
    ),
  );
  return [image, audio, preview];
}

test("two offline imports keep field-generated pictures and preview audio distinct", async (t) => {
  const group = fixture(t);
  for (const [folder, publisher] of [
    [group.mac, "Atlas"],
    [group.phone, "Globe"],
  ] as const) {
    const packagePath = await publish(folder, publisher, folder === group.mac);
    const { db } = group.connect(folder);
    db.invoke("ImportAnkiPackage", { packagePath });
    assert.match(check(db, publisher)[2], /^_orbit-[a-f0-9]{32}_preview-/);
    db.close();
  }
  for (const { db } of await exchange(group))
    assert.notDeepEqual(check(db, "Atlas"), check(db, "Globe"));
});

test("re-export keeps generated names stable and local imports preserve the original layout", async (t) => {
  const group = fixture(t);
  const packagePath = await publish(group.mac, "Atlas", false);
  using local = openCollection(join(group.mac, "local", "collection.anki2"), { create: true });
  local.invoke("ImportAnkiPackage", { packagePath });
  assert.deepEqual(check(local, "Atlas"), [
    "_map-{{Back}}.png",
    "_voice-{{text:Back}}.mp3",
    "_preview-{{Front}}-{{#Back}}{{Back}}{{/Back}}{{^Back}}none{{/Back}}-small.png",
  ]);
  const { db } = group.connect(group.mac);
  db.invoke("ImportAnkiPackage", { packagePath });
  const names = check(db, "Atlas");
  const { databasePath, mediaDirectory } = db;
  db.close();
  const outputPath = join(group.mac, "repacked.apkg");
  await writeDeckPackage({ databasePath, mediaDirectory, outputPath, legacy: false });
  const { db: peer } = group.connect(group.phone);
  peer.invoke("ImportAnkiPackage", { packagePath: outputPath });
  assert.deepEqual(check(peer, "Atlas"), names);
});
