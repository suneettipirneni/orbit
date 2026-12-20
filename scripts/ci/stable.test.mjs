import assert from "node:assert/strict";
import test from "node:test";
import { stableTag } from "./stable.mjs";

test("stable releases match the tag, and compare versions numerically", () => {
  assert.equal(stableTag("0.1.10", "refs/tags/v0.1.10", "v0.1.9"), "v0.1.10");
  assert.equal(stableTag("1.0.0", "refs/heads/main", "v0.9.9"), "v1.0.0");
  for (const version of ["0.1.10-beta", "0.1.09", "0.1.9", "0.1.8"])
    assert.throws(() => stableTag(version, "refs/heads/main", "v0.1.9"));
  for (const ref of ["refs/heads/next", "refs/tags/v1.0.1", "refs/pull/1/merge"])
    assert.throws(() => stableTag("1.0.0", ref, "v0.1.9"));
});
