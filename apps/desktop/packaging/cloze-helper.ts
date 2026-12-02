import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { root } from "@orbit/collection";

export function buildClozeHelper(target: string) {
  if (process.platform !== "darwin" || process.arch !== "arm64") return;
  const sdk = spawnSync("xcrun", ["--sdk", "macosx", "--show-sdk-version"], { encoding: "utf8" });
  if (sdk.status !== 0 || Number.parseInt(sdk.stdout, 10) < 26) return;
  mkdirSync(dirname(target), { recursive: true });
  execFileSync(
    "xcrun",
    [
      "--sdk",
      "macosx",
      "swiftc",
      "-parse-as-library",
      "-O",
      "-target",
      "arm64-apple-macos26.0",
      join(root, "apps/desktop/native/ClozeSuggestion.swift"),
      "-o",
      target,
    ],
    { stdio: "inherit" },
  );
  execFileSync("codesign", ["--force", "--sign", "-", target]);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  buildClozeHelper(join(root, "apps/desktop/dist/helpers/OrbitCloze"));
