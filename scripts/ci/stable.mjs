import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import desktop from "../../apps/desktop/package.json" with { type: "json" };
import { newer } from "../../apps/desktop/src/updates/release.ts";

// Use the same version ordering as installed copies. A new release must
// never send the download page backwards or reuse an existing version.
export function stableTag(version, ref, latest) {
  assert.ok(newer(version, "0.0.0"), "Expected a stable desktop version");
  const tag = "v" + version;
  assert.ok(
    ref === "refs/heads/main" || ref === "refs/tags/" + tag,
    "Release from main or the matching stable tag",
  );
  if (latest)
    assert.ok(newer(version, latest.slice(1)), "Bump the desktop version above " + latest);
  return tag;
}

if (import.meta.main) {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: ref,
    GITHUB_SHA: sha,
    GITHUB_OUTPUT: output,
  } = process.env;
  const api = (path) =>
    JSON.parse(execFileSync("gh", ["api", "repos/" + repo + "/" + path], { encoding: "utf8" }));
  // The release workflow only signs a revision already merged into main.
  const comparison = api("compare/" + sha + "...main");
  assert.equal(comparison.merge_base_commit.sha, sha, "Merge the release commit into main first");
  const latest = api("releases/latest").tag_name;
  const tag = stableTag(desktop.version, ref, latest);
  appendFileSync(output, "tag=" + tag + "\n");
}
