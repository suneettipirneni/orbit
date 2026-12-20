import { generate } from "./report.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
mkdirSync("coverage", { recursive: true });
const raw = mkdtempSync(resolve("coverage/run-"));
console.log("Collecting coverage in", raw);
const coverageEnv = { ...process.env, ORBIT_COVERAGE: raw };
function run(command, args, cwd = ".", env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${command} ${args.join(" ")} failed in ${cwd}`);
}
const failures = [];
function node(cwd, ...args) {
  try {
    run(
      process.execPath,
      ["--import", resolve("scripts/coverage/collect.mjs"), ...args],
      cwd,
      cwd === "apps/sync" ? { ...coverageEnv, ORBIT_SYNC_BROWSER: "1" } : coverageEnv,
    );
  } catch (error) {
    failures.push(error);
  }
}
run(process.execPath, ["--test", "scripts/coverage/*.test.mjs"]);
run("cargo", ["build", "--locked", "--manifest-path", "apps/sync/Cargo.toml"]);
if (process.platform === "darwin") node("apps/desktop", "test/macos-bundle.ts");
const renderers = ["@orbit/sync-server", "@orbit/web"];
try {
  for (const name of renderers)
    run("pnpm", ["--filter", name, "exec", "vite", "build", "--sourcemap", "hidden"]);
  for (const name of [
    "anki-core",
    "anki-renderer",
    "collection",
    "contracts",
    "study-sync",
    "sync-client",
  ]) {
    node(
      "packages/" + name,
      "--test",
      name === "sync-client" ? "test/*.test.js" : "test/*.test.ts",
    );
  }
  for (const name of ["api", "mobile", "desktop"]) node("apps/" + name, "--test", "test/*.test.ts");
  node("apps/site", "--test", "*.test.js", "playback.browser.js");
  node("apps/web", "--test", "src/**/*.test.ts");
  node("apps/sync", "--test", "--test-concurrency=2", "test/*.test.ts");
  // Keep collecting independent scenarios after a failure, but fail the
  // command after reporting so a partial run cannot pass CI.

  for (const name of [
    "editor-audit",
    "workspace-settings",
    "statistics-audit",
    "filtered-deck-audit",
    "electron-smoke",
    "browser-siblings",
    "browser-row-range",
    "study-sets",
    "time-machine",
    "electron-transfers",
    "browser-appearance",
    "browser-sidebar",
    "browser-toolbar",
    "browser-action-shortcuts",
    "browser-inline-editor",
    "browser-tag-catalog",
    "browser-go",
    "browser-infinite",
    "review-content",
    "review-timer",
    "auto-advance",
    "auto-advance-typing",
    "custom-scheduling",
    "preset-subdecks",
    "limit-policies",
    "image-occlusion",
    "fsrs-simulation",
    "delete-note-type",
    "restore-note-type",
    "due-forecast",
    "hourly-reviews",
    "card-distributions",
    "study-day-refresh",
    "latex-settings",
    "card-network-settings",
    "packaged-deck-options",
    "packaged-controls",
    "packaged-workspace",
    "redesigned-workspace",
    "browser-toggles",
    "card-deck-drag",
    "template-deck",
    "note-preview-order",
    "preview-browser-pages",
    "browser-mode-selection",
    "custom-scheduling-recovery",
    "batch-optimization",
    "card-network-runtime",
    "profile-manager",
    "profile-switch",
    "profile-active",
  ]) {
    console.log("Running", name);
    node("apps/desktop", "test/" + name + ".ts");
  }

  await generate(raw);
  if (failures.length) throw new AggregateError(failures, "Coverage suites failed");
} finally {
  if (!process.env.ORBIT_KEEP_COVERAGE) rmSync(raw, { recursive: true, force: true });
  run("pnpm", renderers.flatMap((name) => ["--filter", name]).concat("build"));
}
