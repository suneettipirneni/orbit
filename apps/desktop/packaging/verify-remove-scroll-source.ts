import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";

const checkout = process.argv[2];
if (!checkout)
  throw Error("Pass a checkout of https://github.com/theKashey/react-remove-scroll-bar");
const revision = "8ca9ba5ea52de03308fe8ced94f7b159a44d28ff";
const root = resolve(import.meta.dirname, "../../..");
const store = join(root, "node_modules/.pnpm");
const installations = readdirSync(store).filter((name) =>
  name.startsWith("react-remove-scroll-bar@2.3.8_"),
);
assert.equal(installations.length, 1, "Expected one installed 2.3.8 variant");
const installed = join(store, installations[0]!, "node_modules/react-remove-scroll-bar");
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const upstream = (path: string) =>
  execFileSync("git", ["-C", checkout, "show", `${revision}:${path}`]);
const files = execFileSync(
  "git",
  ["-C", checkout, "ls-tree", "-r", "--name-only", revision, "src"],
  { encoding: "utf8" },
)
  .trim()
  .split("\n");
assert.equal(JSON.parse(readFileSync(join(installed, "package.json"), "utf8")).version, "2.3.8");
const license = upstream("LICENSE");
assert.equal(
  hash(license),
  hash(readFileSync(join(root, "apps/desktop/packaging/notices/remove-scroll-bar.txt"))),
);
const outputs = [];
for (const [folder, target, module] of [
  ["es2019", ts.ScriptTarget.ES2019, ts.ModuleKind.ESNext],
  ["es2015", ts.ScriptTarget.ES5, ts.ModuleKind.ESNext],
  ["es5", ts.ScriptTarget.ES5, ts.ModuleKind.CommonJS],
] as const) {
  for (const sourceFile of files) {
    const source = upstream(sourceFile);
    const publishedFile = `dist/${folder}/${sourceFile.slice(4).replace(/\.tsx?$/, ".js")}`;
    const compiled = ts.transpileModule(source.toString("utf8"), {
      compilerOptions: {
        target,
        module,
        jsx: ts.JsxEmit.React,
        importHelpers: true,
        esModuleInterop: true,
      },
    }).outputText;
    const published = readFileSync(join(installed, publishedFile), "utf8");
    assert.equal(compiled, published, `Byte comparison failed: ${publishedFile}`);
    outputs.push({
      sourceFile,
      sourceSha256: hash(source),
      publishedFile,
      publishedSha256: hash(published),
    });
  }
}
console.log(
  JSON.stringify(
    {
      name: "react-remove-scroll-bar",
      version: "2.3.8",
      repository: "https://github.com/theKashey/react-remove-scroll-bar",
      revision,
      compiler: `typescript@${ts.version}`,
      method:
        "Compile every upstream source file into all three published JavaScript variants and compare output bytes. Compare the upstream LICENSE with the vendored notice. The es2015 folder contains ES5 syntax with ES modules, matching upstream packaging.",
      limitation:
        "Establishes source-content correspondence, not a unique publication commit. Upstream manifest says 2.3.7; npm 2.3.8 gitHead is unavailable.",
      licenseSha256: hash(license),
      outputs,
    },
    null,
    2,
  ),
);
