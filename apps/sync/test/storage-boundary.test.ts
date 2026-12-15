import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

// The CLI orchestrates files and credentials. Its only SQLite registry
// in pairing is the relay's own bootstrap grants. Collection schema and
// native calls belong to the collection package, even for offline tools.
test("pairing and diagnostics use the collection API", () => {
  const root = new URL("../", import.meta.url);
  const files = readdirSync(new URL("pairing/", root), { encoding: "utf8", recursive: true })
    .filter((path) => path.endsWith(".ts") && path !== "grants.ts")
    .map((path) => "pairing/" + path);
  for (const path of ["join.ts", "diagnose.ts", "compare.ts", "enroll.ts", ...files]) {
    const source = readFileSync(new URL(path, root), "utf8");
    assert.doesNotMatch(source, /node:sqlite|@orbit\/anki-core|\.query\s*\(|\.prepare\s*\(/, path);
  }
});
