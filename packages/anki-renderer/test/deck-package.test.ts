import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { python } from "../../collection/test/legacy-engine.ts";
import { writeDeckPackage, unpackCollectionPackage } from "../src/node/index.ts";

test("deck packages share the selected notes, siblings and their referenced media", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-deck-exchange-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const snapshot = join(dir, "snapshot.anki2"),
    native = join(dir, "official.apkg"),
    source = join(dir, "fixture.anki2");
  const data = JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import json,sys
from anki.collection import Collection, DeckIdLimit, ExportAnkiPackageOptions
from pathlib import Path
col=Collection(sys.argv[1])
try:
    first=col.decks.id("Languages::Reading")
    second=col.decks.id("Private deck")
    model=col.models.by_name("Basic (and reversed card)")
    model["css"] += """\n@import "_lesson.css"; .card {background:url(_sky.jpg)}"""
    model["tmpls"][0]["afmt"] += """\n<script>const star = "_star.svg";</script>[sound:_hint.wav]"""
    col.models.save(model)
    n=col.new_note(model); n.fields=["Photo <img src='A&amp;B.jpg'> [sound:声.mp3]", "A [latex]one<br>and<div>two[/latex] and <video src=clip.webm></video>"]
    col.add_note(n, first); ids=n.card_ids()
    private=col.new_note(col.models.by_name("Basic")); private.fields=["UNRELATED_PRIVATE_NOTE_CONTENT","<img src='private.jpg'>"];col.add_note(private,second)
    col.set_config("privateTestConfig","UNRELATED_PROFILE_CONFIGURATION_CONTENT")
    for name in ["A&B.jpg","声.mp3","clip.webm","_lesson.css","_sky.jpg","_star.svg","_hint.wav","latex-ef30b3f4141c33a5bf7044b0d1961d3399c05d50.png","private.jpg","_unused.svg"]:
        col.media.write_data(name,name.encode())
    col.db.execute("vacuum into ?",sys.argv[2])
    col.export_anki_package(out_path=sys.argv[3],limit=DeckIdLimit(first),options=ExportAnkiPackageOptions(with_media=True,with_deck_configs=True))
    print(json.dumps(dict(media=col.media.dir(),nid=n.id,ids=ids,deckId=first)))
finally:
    col.close()
`,
        source,
        snapshot,
        native,
      ],
      { encoding: "utf8" },
    ),
  ) as { media: string; nid: number; ids: number[]; deckId: number };
  const original = await readFile(snapshot);
  const reference = await unpackCollectionPackage({
    packagePath: native,
    outputDirectory: join(dir, "reference"),
  });
  const wanted = (await readdir(reference.mediaDirectory)).sort();
  assert.deepEqual(
    wanted,
    [
      "A&B.jpg",
      "_hint.wav",
      "_lesson.css",
      "_sky.jpg",
      "_star.svg",
      "clip.webm",
      "latex-ef30b3f4141c33a5bf7044b0d1961d3399c05d50.png",
      "声.mp3",
    ].sort(),
  );
  for (const legacy of [false, true]) {
    const packagePath = join(dir, legacy ? "legacy.apkg" : "modern.apkg");
    const summary = await writeDeckPackage({
      databasePath: snapshot,
      outputPath: packagePath,
      mediaDirectory: data.media,
      legacy,
      selection: { mode: "cards", ids: [data.ids[1], data.ids[1]] },
    });
    assert.equal(summary.notes, 1);
    assert.equal(summary.counts.cards, 2);
    assert.equal(summary.version, legacy ? 2 : 3);
    const exported = await unpackCollectionPackage({
      packagePath,
      outputDirectory: join(dir, "out-" + legacy),
    });
    assert.deepEqual((await readdir(exported.mediaDirectory)).sort(), wanted);
    for (const media of wanted)
      assert.deepEqual(
        await readFile(join(exported.mediaDirectory, media)),
        await readFile(join(reference.mediaDirectory, media)),
      );
    const bytes = await readFile(exported.databasePath);
    assert.ok(
      !bytes.includes("UNRELATED_PRIVATE_NOTE_CONTENT") &&
        !bytes.includes("UNRELATED_PROFILE_CONFIGURATION_CONTENT"),
    );
    const db = new DatabaseSync(exported.databasePath, { readOnly: true });
    try {
      assert.equal(db.prepare("select ver from col").get()?.ver, legacy ? 11 : 18);
    } finally {
      db.close();
    }
    const imported = execFileSync(
      python,
      [
        "-c",
        `
import sys,json
from anki.collection import Collection,ImportAnkiPackageRequest
c=Collection(sys.argv[1])
try:
    result=c.import_anki_package(ImportAnkiPackageRequest(package_path=sys.argv[2]))
    print(json.dumps([result.log.found_notes,len(c.find_cards("")),sorted(c.get_note(c.find_notes("")[0]).fields)]))
finally:
    c.close()
`,
        join(dir, "imported-" + legacy + ".anki2"),
        packagePath,
      ],
      { encoding: "utf8" },
    );
    const [found, cards, fields] = JSON.parse(imported);
    assert.equal(found, 1);
    assert.equal(cards, 2);
    assert.match(fields.join(" "), /声.mp3/);
  }
  const existing = join(dir, "already.apkg");
  await writeFile(existing, "existing");
  await assert.rejects(
    writeDeckPackage({ databasePath: snapshot, outputPath: existing, deckId: data.deckId }),
    { code: "EEXIST" },
  );
  await assert.rejects(
    writeDeckPackage({
      databasePath: snapshot,
      outputPath: existing,
      selection: { mode: "notes", ids: [data.nid, 123] },
    }),
    /select|exist/i,
  );
  assert.equal(await readFile(existing, "utf8"), "existing");
  assert.deepEqual(await readFile(snapshot), original);
});
