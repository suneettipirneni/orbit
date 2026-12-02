import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { templateFrames } from "../src/template-layout.ts";

test("preview media follows the current profile, including a switch before the editor reopens", async () => {
  const root = await mkdtemp(join(tmpdir(), "orbit-layout-frames-"));
  const origin = "http://127.0.0.1:5099";
  let profile = "first";
  const frames = templateFrames(async () => ({
    mediaDirectory: join(root, profile),
    ankiAssetsDirectory: root,
  }));
  try {
    for (const name of ["first", "second"]) {
      await mkdir(join(root, name));
      await writeFile(join(root, name, "diagram.txt"), name);
    }
    const [first, again] = await Promise.all([frames.open(origin), frames.open(origin)]);
    assert.equal(first, again);
    const file = new URL("diagram.txt", first);
    assert.equal(await (await fetch(file)).text(), "first");
    profile = "second";
    assert.equal((await fetch(file)).status, 404);
    const second = await frames.open(origin);
    assert.notEqual(second, first);
    assert.equal(await (await fetch(new URL("diagram.txt", second))).text(), "second");
  } finally {
    await frames.close();
    await rm(root, { recursive: true, force: true });
  }
});
