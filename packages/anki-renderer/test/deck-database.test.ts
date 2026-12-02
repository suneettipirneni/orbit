import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { python } from "../../collection/test/legacy-engine.ts";
import { writeDeckPackage, unpackCollectionPackage } from "../src/node/index.ts";

test("legacy and modern sources produce both genuine schemas with indexed Unicode deck hierarchies", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-apkg-schema-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const selected = JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import json,sys
from pathlib import Path
from anki.collection import Collection
p=Path(sys.argv[1])
c=Collection(str(p/'working.anki2'))
nt=c.models.by_name('Basic (and reversed card)')
nt['flds'][0]['id']=-8999999999999999999
nt['flds'][0]['extraFieldOption']='selected option'
nt['tmpls'][1]['id']=8888888888888888888
nt['tmpls'][1]['extraTemplateOption']=[1,2,3]
c.models.save(nt)
preset=c.decks.add_config("My preset")
preset["new"]["extraSetting"]="custom"
preset["new"]["delays"]=[0.25,18]
preset["rev"]["perDay"]=77
c.decks.update_config(preset)
n=c.new_note(nt)
n.fields=['front','back']
first=c.decks.id('Ştiință::Zeta')
second=c.decks.id('apple::ﬃ')
for did in [first,second]:
    d=c.decks.get(did)
    d.update(conf=preset["id"],reviewLimit=0,newLimit=25,desiredRetention=92)
    c.decks.update_dict(d)
c.add_note(n,first)
cards=n.card_ids()
c.db.execute("update cards set did=? where id=?",second,cards[1])
unused=c.new_note(c.models.by_name("Basic"))
unused.fields=["PRIVATE_EXCLUDED_NOTE","secret"]
c.add_note(unused,c.decks.id("PRIVATE_EXCLUDED_DECK"))
c.set_config("ignoreme","PRIVATE_EXCLUDED_CONFIG")
c.db.execute("create table addon_private(value text)")
c.db.execute("insert into addon_private values ('PRIVATE_EXCLUDED_ADDON')")
c.db.execute("vacuum into ?",str(p/'modern.anki2'))
c.close(downgrade=True)
print(json.dumps(dict(nid=n.id,card=cards[0],nt=nt['id'],preset=preset['id'])))
`,
        dir,
      ],
      { encoding: "utf8" },
    ),
  );
  const inspect = `
import sys,json
from anki.collection import Collection,ImportAnkiPackageRequest
c=Collection(sys.argv[1])
if len(sys.argv)>4:
    result=c.import_anki_package(ImportAnkiPackageRequest(package_path=sys.argv[4]))
    assert result.log.found_notes==1
nt=c.models.get(int(sys.argv[2]))
assert nt["flds"][0]["id"] == -8999999999999999999 and nt["tmpls"][1]["id"] == 8888888888888888888
preset=c.decks.get_config(int(sys.argv[3]))
names=sorted(d.name for d in c.decks.all_names_and_ids())
print(json.dumps(dict(integrity=c.db.scalar("pragma integrity_check"),notes=c.note_count(),cards=c.card_count(),
  fields=nt["flds"],templates=nt["tmpls"],nt=nt,preset=preset,decks=[c.decks.by_name(n) for n in names if n!="Default"])))
c.close()
`;
  let reference: Record<string, unknown> | undefined;
  for (const source of ["modern", "working"]) {
    const sourcePath = join(dir, source + ".anki2");
    const original = await readFile(sourcePath);
    for (const legacy of [false, true]) {
      const label = source + (legacy ? "-legacy" : "-modern");
      const packagePath = join(dir, label + ".apkg");
      const result = await writeDeckPackage({
        databasePath: sourcePath,
        outputPath: packagePath,
        legacy,
        withScheduling: true,
        withDeckConfigs: true,
        selection: { mode: "cards", ids: [selected.card] },
      });
      assert.equal(result.notes, 1);
      const extracted = await unpackCollectionPackage({
        packagePath,
        outputDirectory: join(dir, label),
      });
      const bytes = await readFile(extracted.databasePath);
      assert.equal(bytes.includes("PRIVATE_EXCLUDED"), false);
      const db = new DatabaseSync(extracted.databasePath, { readOnly: true });
      try {
        assert.equal(db.prepare("select ver from col").get()!.ver, legacy ? 11 : 18);
      } finally {
        db.close();
      }
      const actual = JSON.parse(
        execFileSync(
          python,
          ["-c", inspect, extracted.databasePath, String(selected.nt), String(selected.preset)],
          { encoding: "utf8" },
        ),
      );
      assert.equal(actual.integrity, "ok");
      assert.equal(actual.notes, 1);
      assert.equal(actual.cards, 2);
      assert.deepEqual(
        actual.decks.map((d: { name: string }) => d.name).sort(),
        ["apple", "apple::ﬃ", "Ştiință", "Ştiință::Zeta"].sort(),
      );
      if (!reference) reference = actual;
      else assert.deepEqual(actual, reference, label);
      const imported = execFileSync(
        python,
        [
          "-c",
          inspect,
          join(dir, "imported-" + label + ".anki2"),
          String(selected.nt),
          String(selected.preset),
          packagePath,
        ],
        { encoding: "utf8" },
      );
      assert.equal(JSON.parse(imported).cards, 2);
    }
    assert.deepEqual(await readFile(sourcePath), original);
  }
});

test("the original Anki 2.1.49 media deck upgrades through both the Node and native exporters", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-original-deck-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const original = join(import.meta.dirname, "fixtures/anki-2.1.49/media.apkg");
  const unpacked = await unpackCollectionPackage({
    packagePath: original,
    outputDirectory: join(dir, "original"),
  });
  const node = join(dir, "node.apkg"),
    native = join(dir, "native.apkg");
  await writeDeckPackage({
    databasePath: unpacked.databasePath,
    outputPath: node,
    withScheduling: true,
    withDeckConfigs: true,
    mediaDirectory: unpacked.mediaDirectory,
  });
  execFileSync(python, [
    "-c",
    `
import sys
from anki.collection import Collection,ExportAnkiPackageOptions
c=Collection(sys.argv[1])
assert sorted(c.models.get(i)["name"] for i in (1348208768231,1348208860315)) == ["Basic","Basic_"]
c.export_anki_package(out_path=sys.argv[2],limit=None,options=ExportAnkiPackageOptions(with_scheduling=True,with_deck_configs=True))
c.close()
`,
    unpacked.databasePath,
    native,
  ]);
  const summaries = [];
  for (const [i, packagePath] of [node, native].entries()) {
    const output = await unpackCollectionPackage({
      packagePath,
      outputDirectory: join(dir, String(i)),
    });
    const raw = execFileSync(
      python,
      [
        "-c",
        `
import sys,json
from anki.collection import Collection
c=Collection(sys.argv[1])
assert c.db.scalar("pragma integrity_check")=="ok"
def indexed(records): return sorted(records,key=lambda x:x["id"])
models=indexed(c.models.all())
assert len(models)==1 and models[0]["id"]==1348208768231
# The fixture has two Basic types. Anki can assign the repair suffix to either ID.
# Orbit processes them in source order and the exported type is the second one.
if sys.argv[2]=="node":
    assert models[0]["name"]=="Basic_"
else:
    assert models[0]["name"] in ("Basic","Basic_")
    models[0]["name"]="Basic_"
print(json.dumps([models,indexed(c.decks.all()),indexed(c.decks.all_config()),c.db.all("select * from notes order by id"),c.db.all("select * from cards order by id")],sort_keys=True))
c.close()
`,
        output.databasePath,
        i === 0 ? "node" : "native",
      ],
      { encoding: "utf8" },
    );
    summaries.push(raw.trim());
  }
  assert.equal(summaries[0], summaries[1]);
});
