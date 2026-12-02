import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readLegacyGlobal, readLegacyProfile } from "../src/native/legacy-profile/index.ts";
import { pickleFields } from "../src/native/legacy-profile/pickle.ts";

// Synthetic CPython protocol 4/2 dictionaries, with genuine PyQt6 reductions
// for QByteArray, QRect, QSize and Qt.Orientation. No user preference data.
const fixture = (name: string) =>
  readFileSync(new URL("./fixtures/legacy-profile/" + name + ".pickle", import.meta.url));
const schema = "CREATE TABLE profiles(name TEXT PRIMARY KEY COLLATE NOCASE,data BLOB NOT NULL)";
test("read-only preference migration handles stock Qt data, memoized values and older protocols", (t) => {
  const base = mkdtempSync(join(tmpdir(), "orbit-prefs-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  assert.deepEqual(readLegacyGlobal(base), {});
  assert.equal(readLegacyProfile(base, "A"), null);
  assert.deepEqual(readdirSync(base), []);
  const path = join(base, "prefs21.db");
  {
    using db = new DatabaseSync(path);
    db.exec(schema);
    const insert = db.prepare("INSERT INTO profiles VALUES (?,?)");
    insert.run("_global", fixture("global"));
    insert.run("Science – 東京", fixture("profile"));
    insert.run("Older", fixture("older"));
    insert.run("Default", Buffer.from([0x80, 4, 0x7d, 0x2e]));
  }
  const before = readFileSync(path);
  assert.deepEqual(readLegacyGlobal(base), { activeProfile: "Science – 東京", language: "ja" });
  const data = readLegacyProfile(base, "science – 東京");
  assert.deepEqual(data, {
    importDirectory: "/examples/日本語",
    exportDirectory: "/examples/日本語",
    sidebarCollapsed: true,
    sync: {
      automatic: false,
      mediaEnabled: false,
      periodicMinutes: 0,
      timeoutSeconds: 70,
      endpoint: "https://example.invalid/anki",
      currentEndpoint: "https://example.invalid/shard-2",
      account: "synthetic-account",
      hkey: "synthetic-session-value",
    },
  });
  assert.deepEqual(readLegacyProfile(base, "Older"), data);
  assert.deepEqual(readLegacyProfile(base, "Default"), {
    importDirectory: "",
    exportDirectory: "",
    sidebarCollapsed: false,
    sync: {
      automatic: true,
      mediaEnabled: true,
      periodicMinutes: 15,
      timeoutSeconds: 60,
      endpoint: "",
      currentEndpoint: "",
      account: "",
      hkey: "",
    },
  });
  assert.equal(readLegacyProfile(base, "Missing"), null);
  assert.equal(readLegacyProfile(base, "_GLOBAL"), null);
  assert.deepEqual(readFileSync(path), before);
  assert.deepEqual(readdirSync(base), ["prefs21.db"]);
});

test("readers observe committed WAL state alone and reject damaged records without recording their contents", (t) => {
  const base = mkdtempSync(join(tmpdir(), "orbit-prefs-wal-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  using writer = new DatabaseSync(join(base, "prefs21.db"));
  writer.exec("PRAGMA journal_mode=WAL;");
  writer.exec(schema);
  writer.prepare("INSERT INTO profiles VALUES (?,?)").run("_global", fixture("global"));
  const insert = writer.prepare("INSERT INTO profiles VALUES (?,?)");
  writer.exec("BEGIN IMMEDIATE");
  insert.run("User", fixture("profile"));
  assert.equal(readLegacyProfile(base, "User"), null);
  writer.exec("COMMIT");
  assert.equal(readLegacyProfile(base, "User")?.sidebarCollapsed, true);
  insert.run(
    "Bad",
    Buffer.concat([fixture("profile").subarray(0, -1), Buffer.from("malformed-private-value")]),
  );
  assert.throws(() => readLegacyProfile(base, "Bad"), {
    message: "Unsupported or damaged legacy profile preferences.",
  });
  // A Qt reducer placed directly in a whitelisted setting remains opaque.
  const opaque = Buffer.concat([
    Buffer.from([0x80, 4, 0x7d, 0x8c, 7]),
    Buffer.from("syncKey"),
    Buffer.from("cPyQt6.QtCore\nQByteArray\n"),
    Buffer.from([0x29, 0x52, 0x73, 0x2e]),
  ]);
  assert.deepEqual(pickleFields(opaque, ["syncKey"]), new Map());
  assert.throws(() =>
    pickleFields(Buffer.from([0x80, 4, 0x95, 255, 255, 255, 255, 0, 0, 0, 0]), []),
  );
});
