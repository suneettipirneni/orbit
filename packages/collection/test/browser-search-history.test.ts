import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { browserSearchHistory } from "../src/native/browser/search-history.ts";

test("browser history migrates stock profile strings and persists the last 30 distinct normalized submissions", (t) => {
  const base = mkdtempSync(join(tmpdir(), "orbit-search-history-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  // Protocol 4 dictionary containing searchHistory: ["deck:Default", "tag:science"].
  const prefs = join(base, "prefs21.db");
  {
    using db = new DatabaseSync(prefs);
    db.exec("CREATE TABLE profiles(name TEXT PRIMARY KEY, data BLOB)");
    db.prepare("INSERT INTO profiles VALUES (?,?)").run(
      "First",
      Buffer.from(
        "80047d8c0d736561726368486973746f72795d288c0c6465636b3a44656661756c748c0b7461673a736369656e636565732e",
        "hex",
      ),
    );
  }
  const original = readFileSync(prefs);
  function open(profile: string) {
    const folder = join(base, profile);
    mkdirSync(folder, { recursive: true });
    const core = openCollection(join(folder, "collection.anki2"), { create: true });
    return { core, history: browserSearchHistory(core, profile) };
  }
  const profile = "First";
  const first = open(profile);
  try {
    assert.deepEqual(first.history({ profile }), ["deck:Default", "tag:science"]);
    assert.throws(
      () => first.history({ profile: "Second", query: "tag:wrong" }),
      /profile changed/,
    );
    assert.throws(() => first.history({ profile, query: "(" }));
    const remember = (query: string) => first.history({ profile, query });
    const latest = remember("tag:one   tag:two")[0];
    assert.deepEqual(remember(" tag:one tag:two "), [latest, "deck:Default", "tag:science"]);
    for (let i = 0; i < 31; i++) remember("tag:entry" + i);
    const expected = Array.from({ length: 30 }, (_, i) => "tag:entry" + (30 - i));
    assert.deepEqual(first.history({ profile }), expected);
    assert.deepEqual(remember("tag:entry5"), [
      "tag:entry5",
      ...expected.filter((q) => q !== "tag:entry5"),
    ]);
  } finally {
    first.core.close();
  }
  const next = open(profile);
  try {
    assert.equal(next.history({ profile })[0], "tag:entry5");
  } finally {
    next.core.close();
  }
  const other = open("Second");
  try {
    assert.deepEqual(other.history({ profile: "Second" }), []);
  } finally {
    other.core.close();
  }
  assert.deepEqual(readFileSync(prefs), original);
});
