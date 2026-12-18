import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { desktopRoots } from "./writers/desktop-sites.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const core = "packages/anki-core";
const native = core + "/native";
const read = (path: string) => readFileSync(join(root, path), "utf8");
function* sources(folder: string, pattern: RegExp) {
  for (const file of readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })) {
    if (pattern.test(file)) yield read(join(folder, file));
  }
}

// A literal like "Undo" could also be a button label. Intersecting the
// strings with real RPC names limits false alarms. Deliberately include
// names stored in helpers before dispatch, not just invoke("...", ...).
//
//   pinned Anki schema + Orbit dispatchers
//                    |
//             known RPC names
//                    |
//    TS literals ----+---- Swift literals
//           |        |        |
//        desktop    both     iOS
function rpcNames() {
  const version = read(native + "/Cargo.toml").match(/\.cache\/(anki-[\d.]+)\/rslib"/)?.[1];
  assert(version, "Cannot locate pinned Anki RPC definitions");
  const names = new Set<string>();
  for (const source of sources(core + "/.cache/" + version + "/proto", /\.proto$/)) {
    for (const [, name] of source.matchAll(/\brpc\s+(\w+)\s*\(/g)) names.add(name);
  }
  assert(names.has("AnswerCard"), "Build the pinned native engine before auditing commands");
  for (const file of ["lib.rs", "ios.rs"]) {
    for (const [, name] of read(native + "/src/" + file).matchAll(/method == "(\w+)"/g))
      names.add(name);
  }
  return names;
}

function referenced(folders: string[], known: Set<string>) {
  const names = new Set<string>();
  for (const folder of folders) {
    for (const source of sources(folder, /\.(tsx?|swift|rs)$/)) {
      for (const [, name] of source.matchAll(/["'`]([A-Z]\w+)["'`]/g)) {
        if (known.has(name)) names.add(name);
      }
    }
  }
  return names;
}

// Compare sorted lists so a command listed twice fails too. The markdown
// is the reviewed expectation. Regenerating it from source in this test
// would silently accept a new writer without anyone checking its effects.
const tables = read("apps/sync/test/writers/commands.md").split("## Commands inside");
function check(table: string, column: number, label: string, actual: Iterable<string>) {
  const expected = table
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .slice(2)
    .flatMap((line) => line.split("|")[column + 2].match(/\w+/g) ?? []);
  assert.deepEqual(
    [...actual].sort(),
    expected.sort(),
    label + " changed. Review the sync effects and update writers/commands.md",
  );
}

test("each host's literal native commands have a review area", () => {
  const known = rpcNames();
  const desktop = referenced(
    desktopRoots.map((folder) => folder + "/src"),
    known,
  );
  // OrbitStudy is the fixed study command surface used by Expo. Audit
  // the underlying RPCs as well as the single outer bridge entry.
  const ios = referenced(["apps/mobile/modules/orbit-anki/ios", native + "/src/study"], known);
  check(
    tables[0],
    0,
    "Shared commands",
    [...desktop].filter((name) => ios.has(name)),
  );
  check(
    tables[0],
    1,
    "Desktop commands",
    [...desktop].filter((name) => !ios.has(name)),
  );
  check(
    tables[0],
    2,
    "iOS commands",
    [...ios].filter((name) => !desktop.has(name)),
  );
});

test("new sync, media and study actions require review even when the outer RPC stays the same", () => {
  function variants(path: string, name: string) {
    const body = read(native + "/src/" + path)
      .split("enum " + name + " {")[1]
      .split("\n}")[0];
    return Array.from(body.matchAll(/^    ([A-Z]\w*)[ ,{(]/gm), (match) => match[1]);
  }
  check(tables[1], 0, "OrbitSync", variants("sync/request.rs", "Request"));
  check(tables[1], 1, "OrbitMedia", variants("media.rs", "Operation"));
  check(tables[2], 0, "OrbitStudy", variants("study/mod.rs", "Request"));
  check(tables[2], 1, "OrbitStudy review", variants("study/review.rs", "Command"));
  check(tables[3], 0, "OrbitProfile", variants("study/profile.rs", "Command"));
  check(tables[4], 0, "Installation", variants("study/profile/install.rs", "Step"));
});
