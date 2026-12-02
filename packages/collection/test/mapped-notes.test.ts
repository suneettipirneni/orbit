import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { ImportOptions, TextPreview } from "@orbit/contracts";
import { python } from "./legacy-engine.ts";
import { writeMappedNotes } from "../src/text-import/mapping.ts";

const baseOptions: ImportOptions = {
  deckId: 1,
  typeId: 1,
  fields: [1, 2],
  tagsColumn: 0,
  html: false,
  duplicates: 0,
  scope: 0,
  tags: "course　autumn",
  updatedTags: "changed",
};
function preview(options = baseOptions): TextPreview {
  return {
    token: "selected",
    name: "source.tsv",
    bytes: 0,
    modified: 0,
    delimiter: 0,
    fixedDelimiter: true,
    fixedHtml: false,
    deckColumn: 0,
    deckName: "",
    typeColumn: 0,
    guidColumn: 0,
    labels: ["", "", "", "", "", ""],
    rows: [],
    types: [{ id: options.typeId ?? 1, name: "Basic", fields: ["Front", "Back"] }],
    defaults: options,
  };
}
async function temp(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-mapping-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function* records(rows: string[][]) {
  yield* rows;
}

test("mapped JSON and official CSV imports produce the same notes, tags, cards, decks and logs", async (t) => {
  const dir = await temp(t);
  const oracle = join(import.meta.dirname, "fixtures", "mapped-notes-oracle.py");
  const { typeId, deckId: other } = JSON.parse(
    execFileSync(python, [oracle, "seed", dir], { encoding: "utf8" }),
  );
  const fixed = { ...baseOptions, typeId };
  async function check(
    name: string,
    rows: string[][],
    file: TextPreview,
    options: ImportOptions,
    headers = "",
  ) {
    await writeFile(join(dir, name + ".case"), JSON.stringify({ rows, headers, options }));
    await writeMappedNotes(join(dir, name + ".json"), records(rows), file, options);
  }

  for (const duplicates of [0, 1, 2]) {
    for (const scope of [0, 1]) {
      await check(
        `policy-${duplicates}-${scope}`,
        [
          ["existing row", "Existing", "updated"],
          ["F<>&'\"\r\nB", "Another", "row　tag"],
          ["ragged"],
          ["", "Existing", ""],
        ],
        preview(fixed),
        { ...fixed, duplicates, scope, fields: [2, 1], tagsColumn: 3, deckId: other },
      );
    }
  }
  await check(
    "skip-field",
    [
      ["Existing", "skip this"],
      ["New front", "unused"],
    ],
    preview(fixed),
    { ...fixed, fields: [1, 0] },
  );
  const varying = { ...fixed, typeId: null, deckId: null, fields: [], tagsColumn: 6 };
  const file = {
    ...preview(fixed),
    typeColumn: 1,
    deckColumn: 2,
    guidColumn: 3,
    fixedHtml: true,
    defaults: { ...varying, html: true },
  };
  const headers =
    "#html:true\n#notetype column:1\n#deck column:2\n#guid column:3\n#tags column:6\n";
  const rows = [
    ["Basic", "Default", "seed-guid", "Changed front", "<b>HTML</b>", "tag\tnew"],
    [String(typeId), String(other), "mapped-one", "Numeric targets", "Kept", "row　tags"],
    ["Cloze", "Created::Child", "mapped-two", "{{c1::月}}", "Lines\n2", ""],
    ["Missing type", "Default", "", "Missing type"],
    ["Basic", "9223372036854775807", "", "Integer deck", "A"],
    ["Basic", "9223372036854775808", "", "Numeric name", "B"],
    ["Basic", "Default", "", "", "Empty first", "tag"],
  ];
  await check("per-row", rows, file, varying, headers);
  await check(
    "override-fixed-targets",
    rows,
    file,
    { ...fixed, deckId: 1, fields: [4, 5], tagsColumn: 6 },
    headers,
  );
  await check(
    "default-deck-name",
    [["Title", "A<B", "row tag"]],
    { ...preview(fixed), deckName: "New::From file", fixedHtml: true },
    { ...fixed, html: true, deckId: null, tagsColumn: 3 },
    "#deck:New::From file\n#html:false\n",
  );
  execFileSync(python, [oracle, "compare", dir], { encoding: "utf8" });
});

test("per-row integer IDs retain all 64 bits and missing columns stay distinct from empty values", async (t) => {
  const out = join(await temp(t), "notes.json");
  const file = { ...preview(), typeColumn: 1, deckColumn: 2, guidColumn: 3 };
  const options = { ...baseOptions, typeId: null, deckId: null, tagsColumn: 6 };
  await writeMappedNotes(
    out,
    records([
      ["+009223372036854775807", "-9223372036854775808", " 01 ", "<>'\"", ""],
      ["9223372036854775808", " 12 ", "", "", "", "　"],
    ]),
    file,
    options,
  );
  const wire = await readFile(out, "utf8");
  assert.match(wire, /"deck":-9223372036854775808,"notetype":9223372036854775807/);
  const [first, second] = JSON.parse(wire).notes;
  assert.deepEqual(
    [first.guid, first.fields, first.tags],
    [" 01 ", ["&lt;&gt;&#x27;&quot;", ""], null],
  );
  assert.deepEqual(
    [second.notetype, second.deck, second.tags],
    ["9223372036854775808", " 12 ", []],
  );
  if (process.platform !== "win32") assert.equal((await stat(out)).mode & 0o077, 0);
});

test("invalid mappings and interrupted readers leave no staged output", async (t) => {
  const dir = await temp(t),
    out = join(dir, "new.json"),
    file = preview();
  for (const bad of [
    { fields: [0, 1] },
    { fields: [1] },
    { fields: [1, 7] },
    { tagsColumn: -1 },
    { typeId: 3 },
    { deckId: null },
    { typeId: null },
    { duplicates: 9 },
    { scope: 1.5 },
  ]) {
    await assert.rejects(writeMappedNotes(out, records([]), file, { ...baseOptions, ...bad }));
    await assert.rejects(stat(out), { code: "ENOENT" });
  }
  async function* failing() {
    yield ["First", "Row"];
    throw Error("interrupted");
  }
  await assert.rejects(writeMappedNotes(out, failing(), file, baseOptions), /interrupted/);
  await assert.rejects(stat(out), { code: "ENOENT" });
  await writeFile(out, "existing");
  await assert.rejects(writeMappedNotes(out, records([]), file, baseOptions), { code: "EEXIST" });
  assert.equal(await readFile(out, "utf8"), "existing");
});
