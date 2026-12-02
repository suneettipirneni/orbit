import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { Call, Commands } from "@orbit/contracts";
import { listMedia } from "../src/media-inventory.ts";
import { replaceMedia } from "../src/media-replacement.ts";

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), "orbit-media-replace-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const directory = join(base, "collection.media");
  await mkdir(directory);
  const name = "Area & Angles.svg",
    target = join(directory, name);
  const source = join(base, "Revised.SVG");
  await writeFile(source, "second");
  await writeFile(target, "first");
  const context = { directory, profile: "One", collectionId: "original" };
  let pick: () => Promise<string | null> = async () => source;
  const call: Call = async (command, input) => {
    if (command === "noteMediaContext") return { ...context } as Commands[typeof command]["output"];
    assert.equal(command, "chooseMediaFile");
    assert.deepEqual(input, { profile: "One", collectionId: "original", name });
    return (await pick()) as Commands[typeof command]["output"];
  };
  async function selection() {
    const [file] = await listMedia(call, context.profile);
    return { profile: context.profile, name, version: file.version };
  }
  return {
    base,
    source,
    target,
    name,
    directory,
    context,
    selection,
    call,
    select(fn: typeof pick) {
      pick = fn;
    },
  };
}

test("same-second replacements publish the selected bytes under the existing name and invalidate the selection", async (t) => {
  const f = await fixture(t);
  const stamp = Math.floor(Date.now() / 1000) + 120;
  await utimes(f.target, stamp, stamp);
  await utimes(f.directory, stamp, stamp);
  const selected = await f.selection();
  const link = join(f.base, "link.svg");
  await symlink(f.source, link);
  f.select(async () => link);
  assert.equal(await replaceMedia(f.call, selected), f.name);
  assert.equal(await readFile(f.target, "utf8"), "second");
  assert.deepEqual(await readdir(f.directory), [f.name]);
  assert.ok(Math.floor((await stat(f.target)).mtimeMs / 1000) > stamp);
  assert.notEqual(Math.floor((await stat(f.directory)).mtimeMs / 1000), stamp);
  await assert.rejects(replaceMedia(f.call, selected), /attachment changed/);
});

test("a cancelled picker, extension mismatch, stale file or reopened collection preserve the current attachment", async (t) => {
  const f = await fixture(t);
  const selected = await f.selection();
  f.select(async () => null);
  assert.equal(await replaceMedia(f.call, selected), null);
  f.select(async () => join(f.base, "wrong.png"));
  await assert.rejects(replaceMedia(f.call, selected), /same file extension/);
  f.select(async () => {
    f.context.collectionId = "reopened";
    return f.source;
  });
  await assert.rejects(replaceMedia(f.call, selected), /collection changed/);
  assert.equal(await readFile(f.target, "utf8"), "first");
  f.context.collectionId = "original";
  f.select(async () => {
    await writeFile(f.target, "external edit");
    return f.source;
  });
  await assert.rejects(replaceMedia(f.call, selected), /attachment changed/);
  assert.equal(await readFile(f.target, "utf8"), "external edit");
  assert.deepEqual(await readdir(f.directory), [f.name]);
});

test("only one concurrent replacement of the same version can publish", async (t) => {
  const f = await fixture(t);
  const selected = await f.selection();
  const results = await Promise.allSettled([
    replaceMedia(f.call, selected),
    replaceMedia(f.call, selected),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(results.find((r) => r.status === "rejected")?.reason.message, /attachment changed/);
  assert.deepEqual(await readdir(f.directory), [f.name]);
});
