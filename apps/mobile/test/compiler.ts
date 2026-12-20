// The headless tests deliberately skip compilation. Verify Metro's production
// transform separately, since a config flag alone won't catch compiler bailouts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const output = await mkdtemp(join(tmpdir(), "orbit-ios-compiler-"));
try {
  execFileSync(
    process.execPath,
    [
      require.resolve("expo/bin/cli"),
      "export",
      "--platform",
      "ios",
      "--no-bytecode",
      "--no-minify",
      "--output-dir",
      output,
    ],
    { stdio: "inherit" },
  );
  const directory = join(output, "_expo/static/js/ios");
  const files = (await readdir(directory)).filter((file) => file.endsWith(".js"));
  const source = (
    await Promise.all(files.map((file) => readFile(join(directory, file), "utf8")))
  ).join("\n");
  // Look inside the component body. A dependency may use the compiler even
  // if the app itself is skipped. Keep these names in sync with the screens.
  for (const name of [
    "LibraryScreen",
    "CardInspector",
    "CardList",
    "TimeMachine",
    "NoteForm",
    "ReviewTurn",
    "OrbitSync",
  ]) {
    const header = new RegExp(
      "function " + name + "\\([^)]*\\)\\s*\\{\\s*var \\$ = \\(0, _reactCompilerRuntime\\.c\\)",
    );
    assert.ok(header.test(source), "Missing React Compiler cache in " + name);
  }
} finally {
  await rm(output, { recursive: true, force: true });
}
