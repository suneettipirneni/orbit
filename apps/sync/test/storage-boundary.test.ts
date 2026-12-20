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
  for (const path of [
    "join.ts",
    "snapshot.ts",
    "diagnose.ts",
    "compare.ts",
    "enroll.ts",
    "rollback.ts",
    "migrate.ts",
    ...readdirSync(new URL("migration/", root))
      .filter((path) => path.endsWith(".ts"))
      .map((path) => "migration/" + path),
    ...files,
  ]) {
    const source = readFileSync(new URL(path, root), "utf8");
    assert.doesNotMatch(
      source,
      /node:sqlite|@orbit\/anki(?:-core|\.js)|\.query\s*\(|\.prepare\s*\(/,
      path,
    );
  }
});

// Hosts may inspect files before opening Anki. Once the native collection
// owns the connection, both bridges must ask it the same questions about
// pairing, migration receipts and pending uploads. Offline diagnostics
// inspect a closed copy and have their own read-only path.
test("open profile hosts delegate replica storage decisions to the native engine", () => {
  for (const folder of ["apps/mobile/modules/orbit-anki/ios", "packages/collection/src/native"]) {
    const root = new URL("../../../" + folder + "/", import.meta.url);
    for (const path of readdirSync(root, { encoding: "utf8", recursive: true })) {
      if (!/\.(ts|swift)$/.test(path) || path === "replica/diagnostics.ts") continue;
      const source = readFileSync(new URL(path, root), "utf8");
      assert.doesNotMatch(
        source,
        /\b(?:from|into|update|join|table)\s+(?:main\.)?orbit_\w+|["']orbit_(?:outbox|stream|set_imports)["']/i,
        folder + "/" + path,
      );
    }
  }
});
