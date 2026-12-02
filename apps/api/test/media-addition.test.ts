import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { python } from "@orbit/collection/test-engine";
import type { Call, Commands } from "@orbit/contracts";
import { addMedia, storeAttachment } from "../src/media-addition.ts";

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), "orbit-media-add-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const directory = join(base, "node.media");
  await mkdir(directory);
  const context = { directory, profile: "User 1", collectionId: "one" };
  const call: Call = async (command) => {
    assert.equal(command, "noteMediaContext");
    return { ...context } as Commands[typeof command]["output"];
  };
  const save = (name: string, data: string) =>
    storeAttachment(call, name, [Buffer.from(data)], 1024);
  return { base, directory, context, call, save };
}

test("attachment names and sync entries agree with the installed Anki writer", async (t) => {
  const { base, directory, save } = await fixture(t);
  const cases = [
    ["Café.WAV", "a"],
    ["Cafe\u0301.wav", "b"],
    ["Café.WAV", "b"],
    ["café.wav", "a"],
    ["CON.JPG", "c"],
    ["Lpt5", "d"],
    ["Page[1]\u00a0&\u00a0Text.TXT", "e"],
    ["name.", "f"],
    ["file", "g"],
    ["file", "h"],
    ["<>" + "星".repeat(50) + ".longextension", "i"],
    ["星".repeat(50) + ".longextension", "j"],
    ["İ".repeat(58) + ".MP3", "k"],
    ["Diagram.SVG", "existing"],
    ["Diagram.SVG", "new"],
  ];
  await writeFile(join(directory, "Diagram.SVG"), "existing");
  const reference = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/attachment-names.py"), base], {
      input: JSON.stringify(cases),
      encoding: "utf8",
    }),
  );
  const names = [];
  for (const [name, data] of cases) names.push((await save(name, data)).name);
  assert.deepEqual(names, reference[0]);
  const db = new DatabaseSync(directory + ".db2");
  try {
    const entries = db.prepare("SELECT fname,csum,dirty FROM media ORDER BY fname").all();
    assert.deepEqual(
      entries.map((row) => [row.fname, row.csum, row.dirty]),
      reference[1],
    );
    db.exec("UPDATE media SET dirty=0");
    await save(names[0], cases[0][1]);
    assert.equal(db.prepare("SELECT count(*) AS n FROM media WHERE dirty=1").get()?.n, 0);
  } finally {
    db.close();
  }
});

test("racing uploads deduplicate matching bytes and retain both different files", async (t) => {
  const { directory, save } = await fixture(t);
  const entries = await Promise.all(
    ["first", "second", "first", "second"].map((data) => save("photo.png", data)),
  );
  assert.deepEqual(entries[0], entries[2]);
  assert.deepEqual(entries[1], entries[3]);
  assert.equal((await readdir(directory)).length, 2);
  assert.equal(await readFile(join(directory, entries[1].name), "utf8"), "second");
  assert.equal(await readFile(join(directory, entries[0].name), "utf8"), "first");
});

test("cancelled picks, failed uploads and collection switches leave the folder untouched", async (t) => {
  const { base, call, context, directory } = await fixture(t);
  const cancel: Call = async (command, input) =>
    command === "chooseMediaFile" ? null : call(command, input);
  assert.equal(await addMedia(cancel, context.profile), null);
  async function* switchProfile() {
    yield Buffer.from("part");
    context.collectionId = "two";
    yield Buffer.from("end");
  }
  await assert.rejects(
    storeAttachment(call, "photo.png", switchProfile(), 32),
    /collection changed/,
  );
  await assert.rejects(storeAttachment(call, "audio.wav", [Buffer.alloc(6)], 5), /smaller/);
  assert.deepEqual(await readdir(directory), []);
  const target = join(base, "outside");
  await writeFile(target, "keep");
  await symlink(target, join(directory, "linked.png"));
  await assert.rejects(
    storeAttachment(call, "linked.png", [Buffer.from("new")], 32),
    /regular file/,
  );
  assert.equal(await readFile(target, "utf8"), "keep");
});

test("a failed sync-entry write rolls back the new file and permits retry", async (t) => {
  const { directory, save } = await fixture(t);
  await save("one.txt", "existing");
  const db = new DatabaseSync(directory + ".db2");
  try {
    db.exec(
      "CREATE TRIGGER fail_write BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT, 'write failed'); END",
    );
    await assert.rejects(save("two.txt", "new"), /write failed/);
    assert.deepEqual(await readdir(directory), ["one.txt"]);
    db.exec("DROP TRIGGER fail_write");
    assert.deepEqual(await save("two.txt", "new"), { name: "two.txt" });
    assert.equal(db.prepare("SELECT dirty FROM media WHERE fname='two.txt'").get()?.dirty, 1);
  } finally {
    db.close();
  }
});
