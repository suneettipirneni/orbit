import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readFieldTypes } from "../src/field-types.ts";
import type { Commands, TextImportContext } from "@orbit/contracts";
import { python } from "./legacy-engine.ts";
import { readTextImportContext } from "../src/text-import/context.ts";

test("text import targets and remembered defaults match Anki's open collection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-import-targets-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const oracle = new URL("./fixtures/text-import-targets.py", import.meta.url);
  const cases = JSON.parse(
    execFileSync(python, [fileURLToPath(oracle), dir], { encoding: "utf8" }),
  ) as Record<
    string,
    { textImport: TextImportContext; fieldTypes: Commands["fieldTypes"]["output"] }
  >;
  for (const [name, expected] of Object.entries(cases)) {
    const path = join(dir, name + ".anki2");
    assert.deepEqual(readFieldTypes(path), expected.fieldTypes, name);
    assert.deepEqual(await readTextImportContext(path, dir), expected.textImport, name);
  }
  const path = join(dir, "initial.anki2");
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
    db.prepare(
      "INSERT OR REPLACE INTO config(key,usn,mtime_secs,val) VALUES ('csvDuplicateResolution',0,0,?)",
    ).run(Buffer.from("2"));
    const cloze = cases.initial.fieldTypes.models.find((model) => model.name === "Cloze")!;
    db.prepare("UPDATE config SET val=? WHERE key='curModel'").run(Buffer.from(String(cloze.id)));
    assert.equal(readFieldTypes(path).selected, cloze.id, "picker sees current WAL");
    const context = await readTextImportContext(path, dir);
    assert.equal(context.duplicates, 2);
    assert.match(
      String(db.prepare("SELECT sql FROM sqlite_schema WHERE name='fields'").get()?.sql),
      /COLLATE unicase/i,
    );
  } finally {
    db.close();
  }
  assert.equal(
    (await readdir(dir)).some((file) => file.startsWith("metadata-")),
    false,
  );
});
