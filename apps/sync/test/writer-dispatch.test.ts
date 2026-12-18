import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { desktopSites } from "./writers/desktop-sites.ts";

const root = new URL("../../../", import.meta.url);

test("desktop indirect commands and database access stay within reviewed call sites", () => {
  const expected = [
    // Dispatch adapters, rendering and searches.
    // Raw protobuf calls bypass the JSON dispatcher. Check the method
    // even when the same name is already used elsewhere through invoke.
    'collection/filtered-sample-config.ts invokeRaw "GetOrCreateFilteredDeck"',
    'collection/native/transfers/import-results.ts invokeRaw "ImportAnkiPackage"',
    'collection/native/transfers/import-results.ts invokeRaw "ImportJsonFile"',
    "anki-core/index.ts invokeRaw method",
    "anki-core/index.ts dbCommand",
    ...Array(3).fill("anki-core/index.ts query PRAGMA"),
    // One call reaches the native backend. The second redirects async
    // open and close through the synchronous lifecycle check.
    ...Array(2).fill("anki-core/index.ts invoke method"),
    "anki-core/index.ts invokeAsync method",
    "anki-renderer/node/collection.ts invoke key",
    "anki-renderer/node/collection/services.ts invoke method",
    "anki-renderer/node/faces/context.ts invoke method",
    "anki-renderer/node/faces/render-nodes.ts invoke method",
    'collection/native/browser/search.ts invoke mode === "notes" ? "SearchNotes" : "SearchCards"',
    "collection/native/decks/fsrs-optimization.ts invokeAsync method",
    // Live commands covered by the retry and two-device tests.
    "collection/native/browser/actions.ts invoke method",
    'collection/native/config.ts invoke undoable ? "SetConfigJson" : "SetConfigJsonNoUndo"',
    'collection/native/history.ts invoke input.direction === "undo" ? "Undo" : "Redo"',
    'collection/native/decks/filtered.ts invoke action === "empty" ? "EmptyFilteredDeck" : "RebuildFilteredDeck"',
    "collection/native/time-machine.ts invoke rpc",
    // Read-only SQL assembled from search fragments or catalog columns.
    "collection/native/card-distributions.ts query PRAGMA",
    "collection/native/distribution-search.ts query retrievability",
    "collection/native/distribution-search.ts query metric",
    "collection/native/forecast-search.ts query WITH",
    "collection/native/editor/model.ts query records",
    // Local sidecars, stock Anki full-sync timestamps and journal modes.
    "collection/native/study-set-storage.ts open studyPath(path, created)",
    'anki-renderer/node/media/sync-entry.ts open directory + ".db2"',
    "collection/native/sync/account.ts query UPDATE",
    ...Array(4).fill("collection/native/sync/collection.ts query PRAGMA"),
    // Copies used for simulation, preview, import, export and recovery.
    "collection/native/decks/fsrs-simulation.ts query VACUUM",
    ...["join", "local-fork", "migration", "seed"].map(
      (name) => "collection/native/replica/" + name + ".ts query PRAGMA",
    ),
    ...["file", "left", "right"].map((name) => "collection/native/replica/compare.ts open " + name),
    "collection/native/replica/local-fork.ts open privateCopy",
    "collection/native/replica/local-fork.ts query ATTACH",
    ...Array(2).fill("collection/native/replica/local-fork.ts query VACUUM"),
    "collection/native/replica/migration.ts open path",
    "collection/native/replica/seed.ts open scratch",
    "collection/native/replica/seed.ts query VACUUM",
    "collection/native/replica/seed.ts query UPDATE",
    ...["ALTER", "ALTER", "DROP", "DROP", "DROP", "INSERT", "INSERT"].map(
      (op) => "anki-core/maintenance/rotation.ts query " + op,
    ),
    ...["path", "stagePath", "finalPath"].map(
      (name) => "anki-renderer/node/package/deck-database.ts open " + name,
    ),
    ...["read-metadata", "schema11", "write-collection"].map(
      (name) => "anki-renderer/node/package/" + name + ".ts open snapshot",
    ),
    "anki-renderer/node/package/unpack-collection.ts open path",
    "anki-renderer/node/template/snapshot.ts open path",
  ];
  assert.deepEqual(desktopSites(), expected.sort());
});

test("iOS keeps raw dispatch and SQL behind the literal-only collection bridge", () => {
  const dir = new URL("apps/mobile/modules/orbit-anki/ios/", root);
  const sites: string[] = [];
  const boundary: string[] = [];
  for (const path of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!path.endsWith(".swift")) continue;
    const source = readFileSync(new URL(path, dir), "utf8");
    // Include references captured by a closure, not just orbit_call(...).
    // StaticString on the Swift entry points keeps the same constraint
    // when a method is renamed or passed to another function.
    for (const [entry] of source.matchAll(/\borbit_call\b|"DBCommand"/g))
      boundary.push(path + " " + entry);
    for (const [, method, type] of source.matchAll(
      /\bfunc\s+(call|data|rows)\s*\(\s*_\s+\w+\s*:\s*(\w+)/g,
    ))
      boundary.push(path + " " + method + " " + type);

    // Backend.data has an unlabeled method argument. Ignore unrelated
    // calls like URLSession.data(for:) and JSONSerialization.data(withJSONObject:).
    for (const [, method, arg] of source.matchAll(
      /(?<!func )\b(call|rows|data)\s*\(\s*((?:"""\s*)?[^,\n)]+)/g,
    )) {
      if (method === "data" && /^\w+\s*:/.test(arg)) continue;
      if (
        method === "rows"
          ? /^"{1,3}\s*(?:SELECT\b|PRAGMA quick_check")/i.test(arg)
          : /^"\w+"$/.test(arg)
      )
        continue;
      sites.push(path + " " + method + " " + arg);
    }
  }
  assert.deepEqual(boundary.sort(), [
    'Backend.swift "DBCommand"',
    "Backend.swift data StaticString",
    "Backend.swift orbit_call",
    "Backend.swift rows StaticString",
    "Collection.swift call StaticString",
    "Collection.swift data StaticString",
    "Collection.swift rows StaticString",
  ]);
  assert.deepEqual(sites.sort(), [
    "Collection.swift data method",
    "Collection.swift data method",
    "Collection.swift rows sql",
    "Collection.swift rows sql",
    // Snapshot the live WAL into a bound, private enrollment path.
    'Enrollment.swift rows "VACUUM INTO ?"',
  ]);
});
