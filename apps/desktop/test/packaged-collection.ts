import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root } from "@orbit/collection";

// Exercise the SDK with the signed app's embedded Node and packaged modules.
const contents = join(root, "apps/desktop/dist/Orbit.app/Contents");
const cwd = join(contents, "Resources/app");
for (const file of ["src/scheduling/program.ts", "frame/scheduling.js"])
  assert.ok(
    (await readFile(join(cwd, "packages/anki-renderer", file), "utf8")).length,
    "Missing scheduling runtime: " + file,
  );
const notices = await readFile(join(contents, "Resources/THIRD_PARTY_NOTICES.txt"), "utf8");
const inventory: { name: string; noticeFiles: string[] }[] = JSON.parse(
  await readFile(join(contents, "Resources/third-party-inventory.json"), "utf8"),
);
for (const name of [
  "react",
  "@base-ui/react",
  "@fontsource-variable/inter",
  "@sqlite.org/sqlite-wasm",
])
  assert.ok(
    inventory.some((entry) => entry.name === name && entry.noticeFiles.length),
    "Missing attribution: " + name,
  );
assert.ok(!notices.includes(root), "Notices must not leak local workspace paths.");
assert.match(notices, /Apache License/);
const nativeDirectory = join(cwd, "packages/anki-core/dist");
const nativeNotices = await readFile(
  join(nativeDirectory, "THIRD_PARTY_NOTICES.native.txt"),
  "utf8",
);
const nativeInventory: {
  target: string;
  packages: { name: string; noticeFiles: string[] }[];
} = JSON.parse(await readFile(join(nativeDirectory, "third-party-native-inventory.json"), "utf8"));
assert.equal(
  nativeInventory.target,
  process.arch === "x64" ? "x86_64-apple-darwin" : "aarch64-apple-darwin",
);
for (const name of ["anki", "napi", "fsrs", "percent-encoding-iri", "intl_pluralrules"])
  assert.ok(
    nativeInventory.packages.some((entry) => entry.name === name && entry.noticeFiles.length),
    "Missing native attribution: " + name,
  );
assert.ok(!nativeNotices.includes(root), "Native notices must not leak local workspace paths.");
assert.match(nativeNotices, /GNU Affero General Public License/i);
assert.match(nativeNotices, /Apache License/);
// Every dependency has bundled notice text, including the declared Apache alternative for htmlescape.
assert.deepEqual(
  nativeInventory.packages.filter((entry) => !entry.noticeFiles.length).map((entry) => entry.name),
  [],
  "Native notice omissions changed; reconcile them in the release audit.",
);
await readFile(join(nativeDirectory, "third-party-native-sources.json"), "utf8");
const agpl = await readFile(join(contents, "Resources/licenses/AGPL-3.0.txt"), "utf8");
assert.match(agpl, /GNU AFFERO GENERAL PUBLIC LICENSE/);
assert.match(agpl, /END OF TERMS AND CONDITIONS/);
assert.ok(agpl.length > 30000, "The full AGPL text must ship, not only a declaration.");
for (const file of await readdir(contents, { recursive: true })) {
  const forbidden =
    /(?:^|\/)(?:\.venv|__pycache__|PyQt[0-9]*|Python(?:[0-9.]+)?(?:\.framework)?|Qt[^/]*\.framework|QtWebEngineProcess)(?:$|\/)|\.py[co]?$/i;
  assert.ok(!forbidden.test(file), "Obsolete runtime in the Mac bundle: " + file);
}
const directory = await mkdtemp(join(tmpdir(), "orbit-packaged-collection-"));
try {
  const result = execFileSync(
    join(contents, "MacOS/Orbit"),
    [
      "--permission",
      "--allow-fs-read=*",
      "--allow-fs-write=" + directory,
      "--allow-addons",
      "--allow-worker",
      "--input-type=module",
      "-e",
      await readFile(new URL("./fixtures/packaged-collection.mjs", import.meta.url), "utf8"),
      directory,
    ],
    { cwd, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 30_000 },
  );
  assert.match(result, /Reviewed and reopened in packaged Node/);
  console.log(result.trim());
} finally {
  await rm(directory, { recursive: true, force: true });
}
