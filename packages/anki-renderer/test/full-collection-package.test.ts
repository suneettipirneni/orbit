import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { link, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import test from "node:test";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { openCollection } from "@orbit/anki-core";
import { python } from "../../collection/test/legacy-engine.ts";
import {
  openAnkiCollection,
  unpackCollectionPackage,
  writeCollectionPackage,
} from "../src/node/index.ts";

const historical = join(import.meta.dirname, "fixtures/anki-2.1.49/media.apkg");

test("Anki and Node exchange full packages in both directions, including schema 18 to 11 conversion", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-colpkg-interop-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // The official engine is an independent fixture producer and acceptance oracle.
  execFileSync(python, [join(import.meta.dirname, "fixtures/collection-packages.py"), dir]);
  execFileSync(python, [
    "-c",
    `
from anki.collection import Collection
from pathlib import Path
import sys
p=Path(sys.argv[1])
c=Collection(str(p/'source.anki2'))
try:
    child=c.decks.id("Vocabulary::French")
    d=c.decks.get(child)
    d.update(newLimit=12,reviewLimitToday={"limit":37,"today":2},desiredRetention=92,md=True,desc="## Greetings")
    c.decks.update(d)
    c.decks.new_filtered("Practice")
    c.set_config("custom-meta", {"id":9223372036854775663})
    preset=c.decks.get_config(1)
    preset['new']['order']=0
    preset['rev']['custom-color']='blue'
    preset['fsrsParams6']=[0.4,0.6]
    c.decks.update_config(preset)
    note=c.get_note(c.db.scalar('select id from notes limit 1'))
    note.tags=['language::French']
    c.update_note(note)
    c.db.execute('insert into graves (oid,type,usn) values (?,?,?)',123456,1,-1)
    for name,legacy in [('rich-legacy',True),('rich-modern',False)]:
        try:
            c.export_collection_package(str(p/(name+'.colpkg')),include_media=True,legacy=legacy)
        finally:
            c.reopen()
finally:
    c.close()
`,
    dir,
  ]);
  const expectedCounts = { decks: 4, notes: 1, cards: 2, reviews: 1 };
  for (const legacy of [false, true]) {
    const flavor = legacy ? "legacy" : "modern";
    const upstream = await unpackCollectionPackage({
      packagePath: join(dir, "rich-" + flavor + ".colpkg"),
      outputDirectory: join(dir, "upstream-" + flavor),
    });
    assert.deepEqual(upstream.counts, expectedCounts);
    assert.equal(
      await readFile(join(upstream.mediaDirectory, "pronunciation.mp3"), "utf8"),
      "media contents",
    );
    const pkg = join(dir, "node-" + flavor + ".colpkg");
    const output = await writeCollectionPackage({
      databasePath: join(dir, "source.anki2"),
      mediaDirectory: join(dir, "source.media"),
      outputPath: pkg,
      legacy,
    });
    assert.deepEqual(output, { version: legacy ? 2 : 3, counts: expectedCounts, mediaFiles: 1 });
    const node = await unpackCollectionPackage({
      packagePath: pkg,
      outputDirectory: join(dir, "node-" + flavor),
    });
    execFileSync(
      python,
      [
        "-c",
        `
import json,sqlite3,sys
from anki.collection import Collection
from anki._backend import RustBackend
from pathlib import Path
official,ours,pkg,out,flavor=sys.argv[1:]
a,b=sqlite3.connect(official),sqlite3.connect(ours)
for table in ('cards','notes','revlog','graves'):
    cols=','.join(row[1] for row in a.execute('pragma table_info('+table+')'))
    assert list(a.execute('select '+cols+' from '+table))==list(b.execute('select '+cols+' from '+table)),table
if flavor=='legacy':
    assert b.execute('select ver from col').fetchone()==(11,)
    for col in ('conf','models','decks','dconf','tags'):
        left,right=[json.loads(db.execute('select '+col+' from col').fetchone()[0]) for db in (a,b)]
        assert left==right,(col,left,right)
a.close()
b.close()
out=Path(out)
out.mkdir()
RustBackend().import_collection_package(col_path=str(out/'test.anki2'),backup_path=pkg,media_folder=str(out/'test.media'),media_db=str(out/'test.media.db2'))
c=Collection(str(out/'test.anki2'))
try:
    assert c.note_count()==1 and c.card_count()==2
    assert c.db.scalar('select flds from notes')=='Moon'+chr(31)+'Lune'
    assert c.db.scalar('select count(*) from revlog')==2
    assert c.get_config('custom-meta')['id']==9223372036854775663
    assert c.decks.by_name('Vocabulary::French')['reviewLimitToday']=={'limit':37,'today':2}
    assert c.decks.by_name('Practice')['dyn']==1
    assert (out/'test.media'/'pronunciation.mp3').read_bytes()==b'media contents'
finally:
    c.close()
`,
        upstream.databasePath,
        node.databasePath,
        pkg,
        join(dir, "original-reader-" + flavor),
        flavor,
      ],
      { stdio: "pipe" },
    );
  }
});

test("legacy archives, extraction limits, no-clobber writes, and invalid media", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-colpkg-safety-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const read = await unpackCollectionPackage({
    packagePath: historical,
    outputDirectory: join(dir, "old"),
    markSchemaModified: true,
  });
  assert.equal(read.version, 1);
  assert.equal(await readFile(join(read.mediaDirectory, "foo.wav"), "utf8"), "abc\n");
  const oldMarker = "removed from schema 11";
  const oldDb = new DatabaseSync(read.databasePath);
  try {
    oldDb.exec("pragma secure_delete=off; create table removed(value)");
    oldDb.prepare("insert into removed values(?)").run(oldMarker.repeat(4096));
    oldDb.exec("drop table removed");
  } finally {
    oldDb.close();
  }
  assert.ok((await readFile(read.databasePath)).includes(oldMarker));
  const noMedia = join(dir, "no-media.colpkg");
  await writeCollectionPackage({
    databasePath: read.databasePath,
    outputPath: noMedia,
    legacy: true,
  });
  const exported = await unpackCollectionPackage({
    packagePath: noMedia,
    outputDirectory: join(dir, "none"),
  });
  assert.equal(exported.mediaFiles, 0);
  assert.ok(!(await readFile(exported.databasePath)).includes(oldMarker));
  const existing = join(dir, "existing");
  await writeFile(existing, "keep");
  await assert.rejects(
    writeCollectionPackage({ databasePath: read.databasePath, outputPath: existing }),
    /exist/i,
  );
  assert.equal(await readFile(existing, "utf8"), "keep");
  const limited = join(dir, "limited");
  await assert.rejects(
    unpackCollectionPackage({
      packagePath: historical,
      outputDirectory: limited,
      maxMediaBytes: 1,
    }),
    /size limit/,
  );
  await assert.rejects(stat(limited), /ENOENT/);
  await assert.rejects(
    unpackCollectionPackage({
      packagePath: historical,
      outputDirectory: limited,
      expectedFile: { dev: "0", ino: "0", mtimeNs: "0", size: "0", ctimeNs: "0" },
    }),
    /changed/,
  );
  for (const [index, name] of ["../out", "duplicate"].entries()) {
    const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    await zip.add("collection.anki2", new Uint8ArrayReader(await readFile(read.databasePath)));
    const mapping = index === 0 ? { "0": name } : { "0": name, "1": name };
    await zip.add("media", new Uint8ArrayReader(Buffer.from(JSON.stringify(mapping))));
    for (const key of Object.keys(mapping))
      await zip.add(key, new Uint8ArrayReader(Buffer.from("abc")));
    const pkg = join(dir, "bad" + index);
    await writeFile(pkg, await zip.close());
    await assert.rejects(unpackCollectionPackage({ packagePath: pkg, outputDirectory: limited }));
    await assert.rejects(stat(limited), /ENOENT/);
  }
});

test("failed owner snapshots clean up without publishing or altering the original", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-source-capture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outputPath = join(dir, "out.colpkg");
  const source = join(dir, "live.anki2");
  await writeFile(source, "original");
  let snapshot = "";
  for (const mode of ["failed", "linked", "journal"]) {
    await assert.rejects(
      writeCollectionPackage({
        outputPath,
        legacy: true,
        async createSnapshot(path) {
          snapshot = path;
          if (mode === "linked") return link(source, path);
          await writeFile(path, "partial");
          if (mode === "failed") throw Error("Collection changed");
          await writeFile(path + "-wal", "uncheckpointed");
        },
      }),
      mode === "failed"
        ? /Collection changed/
        : mode === "linked"
          ? /independent/
          : /Close the export snapshot/,
    );
    await assert.rejects(stat(snapshot), { code: "ENOENT" });
    await assert.rejects(stat(outputPath), { code: "ENOENT" });
    assert.equal(await readFile(source, "utf8"), "original");
  }
});

test("modern exports compact live and closed databases with Anki’s Unicode name order", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-compact-export-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const collection = await openAnkiCollection(path, { create: true });
  try {
    for (const name of ["Strau", "Straße", "straße eins", "Zebra", "apfel"])
      await collection.createDeck("Vokabeln::" + name);
  } finally {
    await collection.close();
  }
  const marker = "removed export fixture";
  const db = new DatabaseSync(path);
  try {
    db.exec("pragma secure_delete=off; create table scratch(value)");
    db.prepare("insert into scratch values(?)").run(marker.repeat(10000));
    db.exec("drop table scratch");
  } finally {
    db.close();
  }
  assert.ok((await readFile(path)).includes(marker));
  const reopened = await openAnkiCollection(path);
  const live = join(dir, "live.colpkg");
  try {
    await reopened.exportPackage(live);
  } finally {
    await reopened.close();
  }
  const closed = join(dir, "closed.colpkg");
  await writeCollectionPackage({ databasePath: path, outputPath: closed });
  for (const [index, packagePath] of [live, closed].entries()) {
    const { databasePath } = await unpackCollectionPackage({
      packagePath,
      outputDirectory: join(dir, "restored-" + index),
    });
    assert.ok(!(await readFile(databasePath)).includes(marker));
    execFileSync(python, [
      "-c",
      `
import sys
from anki.collection import Collection
col = Collection(sys.argv[1])
try:
    assert col.db.scalar('pragma integrity_check') == 'ok'
    assert col.db.scalar('pragma freelist_count') == 0
    assert col.decks.by_name('VOKABELN::STRASSE')['name'] == 'Vokabeln::Straße'
finally:
    col.close()
`,
      databasePath,
    ]);
  }
  assert.ok((await readFile(path)).includes(marker), "only the private snapshot was compacted");
});

test("desktop staging and native restore reject an archive carrying another replica's queue", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-replica-archive-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { databasePath } = await unpackCollectionPackage({
    packagePath: historical,
    outputDirectory: join(dir, "source"),
  });
  {
    using source = new DatabaseSync(databasePath);
    source.exec("CREATE TABLE orbit_outbox(id TEXT); INSERT INTO orbit_outbox VALUES ('pending')");
  }
  // Build the archive independently. Orbit's normal exporter would
  // remove this private table before either reader could see it.
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await zip.add("collection.anki2", new Uint8ArrayReader(await readFile(databasePath)));
  await zip.add("media", new Uint8ArrayReader(Buffer.from("{}")));
  const packagePath = join(dir, "foreign.colpkg");
  await writeFile(packagePath, await zip.close());
  const outputDirectory = join(dir, "staging");
  await assert.rejects(unpackCollectionPackage({ packagePath, outputDirectory }), /Orbit Sync/);
  await assert.rejects(stat(outputDirectory), { code: "ENOENT" });

  const colPath = join(dir, "collection.anki2");
  const local = openCollection(colPath, { create: true });
  local.invoke("CloseCollection");
  const before = await readFile(colPath);
  assert.throws(
    () =>
      local.invoke("ImportCollectionPackage", {
        colPath,
        backupPath: packagePath,
        mediaFolder: join(dir, "collection.media"),
        mediaDb: join(dir, "collection.media.db2"),
      }),
    /Orbit Sync/,
  );
  assert.deepEqual(await readFile(colPath), before);
});
