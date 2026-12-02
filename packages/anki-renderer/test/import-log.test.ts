import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { python } from "../../collection/test/legacy-engine.ts";
import { openAnkiImportLog } from "../src/node/index.ts";

test("Anki import results retain group order, Unicode fields and arbitrary pages", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-import-log-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "log.pb");
  execFileSync(python, [
    "-c",
    `
from anki.import_export_pb2 import ImportResponse
import sys
with open(sys.argv[1],"wb") as f:
    for i in range(47):
        log=ImportResponse.Log(found_notes=91)
        for key in ["new","first_field_match","conflicting","duplicate","missing_notetype","missing_deck","empty_first_field","updated"]:
            row=getattr(log,key).add()
            row.id.nid=i+1
            row.fields.extend([str(i), "é星"*40000 if i==22 else key, ""])
        f.write(log.SerializeToString())
`,
    path,
  ]);
  const log = await openAnkiImportLog(path);
  try {
    assert.equal(log.report.found, 91);
    assert.deepEqual(
      log.report.groups.map((g) => g.label),
      [
        "Added",
        "Updated",
        "Unchanged",
        "First field matched",
        "Conflicting",
        "Missing note type",
        "Missing deck",
        "Empty first field",
      ],
    );
    for (const g of log.report.groups) {
      assert.equal(g.count, 47);
      assert.equal(g.examples.length, 20);
      assert.deepEqual(g.examples[0], ["0", g.key, ""]);
      assert.deepEqual(g.examples[19], ["19", g.key, ""]);
      const page = await log.rows(g.key, 21);
      assert.equal(page.length, 20);
      assert.deepEqual(page[1], ["22", "é星".repeat(40000), ""]);
      assert.deepEqual((await log.rows(g.key, 46))[0], ["46", g.key, ""]);
    }
    assert.deepEqual(await log.rows("new", 54), []);
    await assert.rejects(log.rows("unknown", 0), /Unknown/);
    await assert.rejects(log.rows("new", -1), /Unknown/);
  } finally {
    await log.close();
  }
  await writeFile(path, Buffer.from([0x0a, 0x20, 0x00]));
  await assert.rejects(openAnkiImportLog(path), /length/);
});
