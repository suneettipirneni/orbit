import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { installRuntime } from "../packaging/runtime.ts";
import { installThirdPartyNotices } from "../packaging/third-party-notices.ts";

test("distribution includes licenses for bundled dependencies", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-notices-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const items = await installThirdPartyNotices(folder);
  const notices = await readFile(join(folder, "THIRD_PARTY_NOTICES.txt"), "utf8");
  assert.deepEqual(
    JSON.parse(await readFile(join(folder, "third-party-inventory.json"), "utf8")),
    items,
  );
  for (const name of ["react", "@fluent/bundle", "quickjs-emscripten"]) {
    const item = items.find((row) => row.name === name);
    assert.ok(item?.noticeFiles.length, name);
    assert.ok(notices.includes(name + " " + item.version));
  }
});

test(
  "macOS runtime resolves its entrypoint, linked workspaces and native components",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const folder = await mkdtemp(join(tmpdir(), "orbit-runtime-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    await installRuntime(folder, "0.1.2");
    const manifest = JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
    assert.equal(manifest.version, "0.1.2");
    for (const file of [
      manifest.main,
      "apps/desktop/dist/orbit-sidebar.node",
      "apps/web/dist/index.html",
      "node_modules/@orbit/api/package.json",
      "node_modules/@orbit/study-sync/src/shelf.ts",
      "node_modules/quickjs-emscripten/package.json",
    ])
      await access(join(folder, file));
  },
);
