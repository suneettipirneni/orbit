import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { join } from "node:path";
import { root, python } from "./legacy-engine.ts";
test("Anki collection, scheduler and note editing round trips", () => {
  const result = spawnSync(
    python,
    ["-m", "unittest", "discover", "-s", join(root, "packages/collection/test"), "-p", "test_*.py"],
    {
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, result.stderr);
});
