import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { gunzipSync } from "node:zlib";
import type { ExportRequest } from "@orbit/contracts";
import { writeNoteText } from "../src/note-text-export.ts";

const fixtures = join(import.meta.dirname, "fixtures", "note-text");
const defaults: ExportRequest = { profile: "Test", format: "notes", include: [] };

async function snapshot(t: TestContext, name = "collection") {
  const dir = await mkdtemp(join(tmpdir(), "orbit-note-text-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const contents = gunzipSync(await readFile(join(fixtures, name + ".sqlite.gz")));
  await writeFile(path, contents);
  return { dir, path, contents };
}

test("TypeScript note export matches the pinned engine byte for byte", async (t) => {
  const { dir, path, contents } = await snapshot(t);
  const db = new DatabaseSync(path, { readOnly: true });
  let children: number[], cardIds: number[], noteId: number;
  try {
    children = db
      .prepare(
        "select id from decks not indexed where name like 'Study (%)' or instr(name,char(31)) > 0 order by length(name)",
      )
      .all()
      .map((row) => Number(row.id));
    noteId = Number(db.prepare("select id from notes where guid='rev#id'").get()!.id);
    cardIds = db
      .prepare("select id from cards where nid=? order by ord")
      .all(noteId)
      .map((row) => Number(row.id));
  } finally {
    db.close();
  }
  assert.equal(children.length, 2);
  assert.equal(cardIds.length, 2);

  async function compare(
    fixture: string,
    args: Partial<ExportRequest>,
    count: number,
    filename = fixture,
  ) {
    const out = join(dir, filename + ".txt");
    assert.equal(await writeNoteText(path, out, { ...defaults, ...args }), count);
    assert.deepEqual(await readFile(out), await readFile(join(fixtures, fixture + ".tsv")));
  }
  const metadata = ["guid", "deck", "notetype", "tags"] as const;
  await compare("all-html", { include: ["html", ...metadata] }, 3);
  await compare("all-plain", { include: [...metadata] }, 3);
  await compare("bare", {}, 3);
  await compare("child", { deckId: children[1], include: ["deck", "tags"] }, 1);
  await compare(
    "selected",
    { selection: { mode: "cards", ids: [cardIds[1], ...cardIds] }, include: ["notetype", "html"] },
    1,
  );
  await compare(
    "selected",
    { selection: { mode: "notes", ids: [noteId, noteId] }, include: ["notetype", "html"] },
    1,
    "by-note",
  );
  const parent = join(dir, "parent.txt");
  assert.equal(await writeNoteText(path, parent, { ...defaults, deckId: children[0] }), 2);
  const parentNotes = await readFile(parent, "utf8");
  assert.match(parentNotes, /東京/);
  assert.match(parentNotes, /Keep bold/);
  assert.doesNotMatch(parentNotes, /trailing lines/);

  const empty = join(dir, "empty.txt");
  assert.equal(await writeNoteText(path, empty, { ...defaults, deckId: 1, include: ["tags"] }), 0);
  assert.equal(await readFile(empty, "utf8"), "#separator:tab\n#html:false\n#tags column:1\n");
  assert.deepEqual(await readFile(path), contents);
});

test("original schema-11 note, deck and note-type metadata export directly", async (t) => {
  const { dir, path } = await snapshot(t, "historical");
  const out = join(dir, "original.txt");
  assert.equal(
    await writeNoteText(path, out, { ...defaults, include: ["guid", "notetype", "deck", "tags"] }),
    1,
  );
  const content = await readFile(out, "utf8");
  assert.match(content, /#tags column:6\n/);
  assert.match(content, /cU1%zNUzk1\tBasic\t[^\t\n]+\thello\tworld\t\n/);
});

test("stale, empty or ambiguous scopes preserve the destination", async (t) => {
  const { path, dir } = await snapshot(t);
  const output = join(dir, "destination.txt");
  await writeFile(output, "Existing");
  for (const mode of ["cards", "notes"] as const) {
    for (const ids of [[], [23], [0], [1.5]]) {
      await assert.rejects(
        writeNoteText(path, output, { ...defaults, selection: { mode, ids } }),
        /[Ss]elect/,
      );
    }
  }
  await assert.rejects(writeNoteText(path, output, { ...defaults, deckId: -1 }), /deck/);
  await assert.rejects(
    writeNoteText(path, output, { ...defaults, deckId: 1, selection: { mode: "notes", ids: [1] } }),
    /scope/,
  );
  await assert.rejects(writeNoteText(path, output, defaults), { code: "EEXIST" });
  assert.equal(await readFile(output, "utf8"), "Existing");
});
