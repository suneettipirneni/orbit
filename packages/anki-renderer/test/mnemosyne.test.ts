import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, copyFile, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { python } from "../../collection/test/legacy-engine.ts";
import { prepareMnemosyneImport } from "../src/node/index.ts";

const upstream = join(import.meta.dirname, "fixtures/mnemosyne/mnemo.db");
async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-mnemosyne-test-"));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const databasePath = join(dir, "input.db"),
    outputPath = join(dir, "prepared.json");
  await copyFile(upstream, databasePath);
  return { dir, databasePath, outputPath, deckId: 1 };
}
function oracle(path: string, deckId: number) {
  return JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import sys
from anki.foreign_data import mnemosyne
print(mnemosyne.serialize(sys.argv[1],int(sys.argv[2])))
`,
        path,
        String(deckId),
      ],
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .at(-1)!,
  );
}
test("reads the unmodified Anki fixture and its foreign JSON imports into the selected deck", async (t) => {
  const options = await setup(t);
  const profile = join(options.dir, "target.anki2");
  options.deckId = Number(
    execFileSync(python, [
      "-c",
      `import sys;from anki.collection import Collection;c=Collection(sys.argv[1]);print(c.decks.id("From Mnemosyne"));c.close()`,
      profile,
    ]),
  );
  const source = await readFile(options.databasePath);
  await chmod(options.databasePath, 0o444);
  assert.deepEqual(await prepareMnemosyneImport(options), { notes: 5 });
  const actual = JSON.parse(await readFile(options.outputPath, "utf8"));
  assert.deepEqual(actual, oracle(options.databasePath, options.deckId));
  assert.equal((await stat(options.outputPath)).mode & 0o777, 0o600);
  const outcome = JSON.parse(
    execFileSync(
      python,
      [
        "-c",
        `
import json,sys
from anki.collection import Collection
c=Collection(sys.argv[1])
result=c.import_json_file(sys.argv[2])
print(json.dumps([result.log.found_notes,c.db.all("select did, count(*) from cards group by did"),len(c.find_cards("is:review")),sorted(c.tags.all())]))
c.close()
`,
        profile,
        options.outputPath,
      ],
      { encoding: "utf8" },
    ),
  );
  assert.deepEqual(outcome, [5, [[options.deckId, 7]], 6, ["a_longer_tag", "tag_1"]]);
  assert.deepEqual(await readFile(options.databasePath), source);
});
test("sees committed WAL state and matches Anki for all four note types, optional fields and reordered reviews", async (t) => {
  const o = await setup(t);
  const writer = new DatabaseSync(o.databasePath);
  t.after(() => writer.close());
  writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0");
  writer.exec(`UPDATE global_variables SET value='3' WHERE key='version';
    INSERT INTO facts(_id) VALUES(6),(7),(8),(9);
    INSERT INTO data_for_fact VALUES(6,'text','{{c1::answer}}'),(7,'f','no card'),(8,'f','reordered');
    INSERT INTO cards(_fact_id,fact_view_id,tags,last_rep,next_rep,easiness,acq_reps,ret_reps,lapses)
      VALUES(6,'5.1','new cloze',-1,-1,2.5,0,0,0),(8,'2::extra.2','tag 2, repeated',100,172999,2.75,5,3,2),
            (8,'2::extra.1','repeated, full　width',100,90,1.8,4,1,1);
    UPDATE cards SET fact_view_id='1::family.1' WHERE _fact_id=1;
    UPDATE cards SET fact_view_id='3::family.2' WHERE fact_view_id='3.2';
    INSERT INTO data_for_fact VALUES (7,'b','old'),(7,'b','updated');`);
  const field =
    'first\r\n<$>x</$><$$>y</$$><LaTeX>z</LATEX>\n<audio src="media.ogg"></audio><audio src="second.ogg">';
  writer.prepare("UPDATE data_for_fact SET value=? WHERE _fact_id=7 AND key='f'").run(field);
  writer.exec("BEGIN; UPDATE data_for_fact SET value='uncommitted' WHERE _fact_id=6");
  assert.deepEqual(await prepareMnemosyneImport(o), { notes: 8 });
  const actual = JSON.parse(await readFile(o.outputPath, "utf8"));
  assert.deepEqual(actual, oracle(o.databasePath, o.deckId));
  const cloze = actual.notes.find((n: { notetype: string }) => n.notetype === "Mnemosyne-Cloze");
  assert.deepEqual(cloze.fields, ["{{c1::answer}}"]);
  assert.match(JSON.stringify(actual.notes), /\[sound:second\.ogg\]/);
  assert.equal(actual.notetypes.length, 4);
  writer.exec("ROLLBACK");
});
test("reports malformed or missing input and preserves an existing destination", async (t) => {
  const o = await setup(t);
  await writeFile(o.outputPath, "existing");
  await assert.rejects(prepareMnemosyneImport(o), { code: "EEXIST" });
  assert.equal(await readFile(o.outputPath, "utf8"), "existing");
  const missing = join(o.dir, "missing.db"),
    out = join(o.dir, "new.json");
  await assert.rejects(prepareMnemosyneImport({ ...o, databasePath: missing, outputPath: out }));
  await assert.rejects(stat(missing), { code: "ENOENT" });
  const input = new DatabaseSync(o.databasePath);
  try {
    for (const [sql, error] of [
      ["UPDATE cards SET fact_view_id='1.invalid' WHERE _id=1", /unknown format/],
      ["UPDATE cards SET fact_view_id='4.7' WHERE _id=1", /unknown fact view/],
      ["UPDATE cards SET _fact_id=999 WHERE _id=1", /missing fact/],
    ] as const) {
      input.exec(sql);
      await assert.rejects(prepareMnemosyneImport({ ...o, outputPath: out }), error);
      await assert.rejects(stat(out), { code: "ENOENT" });
    }
  } finally {
    input.close();
  }
  assert.deepEqual((await readdir(o.dir)).sort(), ["input.db", "prepared.json"]);
});
