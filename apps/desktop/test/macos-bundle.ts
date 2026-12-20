import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageMacOS } from "../packaging/macos.ts";

// Never overwrite the developer's signed app or launch the temporary copy.
const output = await mkdtemp(join(tmpdir(), "orbit-bundle-"));
try {
  await packageMacOS(output);
  assert.deepEqual(await readdir(output), ["Orbit.app"]);
  const contents = join(output, "Orbit.app", "Contents");
  const info = JSON.parse(
    execFileSync("plutil", ["-convert", "json", "-o", "-", join(contents, "Info.plist")], {
      encoding: "utf8",
    }),
  );
  assert.equal(info.CFBundleIdentifier, "app.orbitstudy.desktop");
  await access(join(contents, "MacOS", info.CFBundleExecutable));
  await access(join(contents, "Resources", info.CFBundleIconFile));
  await access(join(contents, "Resources", "app/apps/web/dist/index.html"));
  const extensions = info.CFBundleDocumentTypes.flatMap(
    (type: { CFBundleTypeExtensions: string[] }) => type.CFBundleTypeExtensions,
  );
  for (const extension of ["apkg", "colpkg", "ankipatch"])
    assert.ok(extensions.includes(extension));
} finally {
  await rm(output, { recursive: true, force: true });
}
