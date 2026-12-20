import { bundleSource } from "./bundle-source.mjs";
import { lineCounts } from "./line-counts.mjs";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CoverageReport } from "monocart-coverage-reports";
import { compileComponent } from "./typescript.mjs";

// Inventory first, including modules no test imported. Skip test fixtures,
// build configuration and benchmarks, but keep CLI and platform entrypoints.
const inventory = new Set(
  execFileSync("git", ["ls-files", "-co", "--exclude-standard", "apps", "packages"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter(
      (path) =>
        /\.[cm]?[jt]sx?$/.test(path) &&
        !/(\.d\.ts|\.test\.\w+|\.config\.\w+)$/.test(path) &&
        !/(^|\/)(test|tests|bench|design|scripts|fixtures|benchmark[^/]*)(\/|$)/.test(path) &&
        (/^(apps|packages)\/[^/]+\/(src|app|public|api|frame|modules|widgets|packaging)\//.test(
          path,
        ) ||
          path.startsWith("apps/sync/")),
    ),
);
const read = (path) => readFileSync(path, "utf8");
const isSource = (path) => inventory.has(path);
function prepare(entry, path) {
  // Node 24 strips types in place, preserving V8's UTF-16 offsets.
  if (!entry.empty && path.endsWith(".ts")) entry.source = stripTypeScriptTypes(entry.source);
  if ((entry.empty && /\.tsx?$/.test(path)) || path.endsWith(".tsx")) {
    const result = compileComponent(entry.source, path);
    entry.source = result.outputText;
    entry.sourceMap = JSON.parse(result.sourceMapText);
    entry.sourceMap.sources = [entry.url];
  }
}

export async function generate(raw) {
  const report = new CoverageReport({
    name: "Orbit JS and TypeScript",
    outputDir: "coverage/report",
    reports: ["v8", "v8-json"],
    sourceFilter: isSource,
    all: {
      dir: ["apps", "packages"],
      filter: (path) => isSource(relative(".", path)),
      transformer: (entry) => prepare(entry, entry.sourcePath),
    },
  });
  report.cleanCache();
  for (const file of readdirSync(raw)) {
    const scripts = JSON.parse(read(resolve(raw, file)));
    const entries = [];
    for (const entry of scripts) {
      if (entry.url.startsWith("file:")) {
        const path = relative(".", fileURLToPath(entry.url));
        if (!isSource(path)) continue;
        entry.source = read(path);
        prepare(entry, path);
      } else {
        const { pathname } = new URL(entry.url);
        const asset =
          (pathname === "/account.js" ? "apps/sync/dist/accounts" : "apps/web/dist") + pathname;
        entry.source = bundleSource(entry, asset, read(asset));
        entry.url = pathToFileURL(asset).href;
        entry.sourceMap = JSON.parse(read(asset + ".map"));
        entry.sourceMap.sources = entry.sourceMap.sources.map(
          (path) => new URL(path, entry.url).href,
        );
      }
      entries.push(entry);
    }
    if (entries.length) await report.add(entries);
  }
  const results = await report.generate();
  const summary = lineCounts(results.files, inventory);
  writeFileSync("coverage/report/lines.json", JSON.stringify(summary, null, 2) + "\n");
  for (const [key, row] of Object.entries(summary))
    console.log(key, row.covered, row.total, ((row.covered * 100) / row.total).toFixed(1) + "%");
}
if (import.meta.main) await generate(process.argv[2]);
