import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { inspectAnkiPackage, openAnkiImportLog, writeDeckPackage } from "@orbit/anki-renderer/node";
import { transferCommands } from "../src/native/transfers/index.ts";

test("native transfer owner imports staged text and deck packages, preserves reports and backs up a live WAL", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "orbit-owner-transfers-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  using core = openCollection(join(temp, "Profile", "collection.anki2"), {
    create: true,
    language: "en-US",
    allowSnapshotReaders: true,
  });
  const identity = { profile: "Profile", collectionId: "first-session" };
  {
    using prefs = new DatabaseSync(join(temp, "prefs21.db"));
    prefs.exec("CREATE TABLE profiles(name TEXT PRIMARY KEY COLLATE NOCASE, data BLOB)");
    prefs
      .prepare("INSERT INTO profiles VALUES(?,?)")
      .run(
        "Profile",
        readFileSync(new URL("./fixtures/legacy-profile/profile.pickle", import.meta.url)),
      );
  }
  const commands = transferCommands(core, {
    ...identity,
    language: "en-US",
    release: () => core.close(),
  });
  assert.equal(commands.transferContext().currentDeckId, 1);
  assert.equal(commands.transferContext().importDirectory, "/examples/日本語");
  assert.equal(commands.transferContext().exportDirectory, "/examples/日本語");
  commands.rememberTransferDirectory({ profile: "Profile", kind: "export", directory: temp });
  assert.equal(commands.transferContext().exportDirectory, temp);
  const deck = { id: 1 };
  const typeId = Number(
    core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }).ntid,
  );
  const path = join(temp, "notes.json");
  writeFileSync(
    path,
    JSON.stringify({
      default_deck: deck.id,
      default_notetype: typeId,
      notes: [{ fields: ["A planet?", "Mercury"], tags: ["orbit"] }],
    }),
  );
  const input = {
    ...identity,
    typeId,
    deckId: 1,
    fields: ["Front", "Back"],
    path,
    logPath: join(temp, "text.pb"),
  };
  assert.throws(
    () => commands.applyMappedNotes({ ...input, fields: ["Other", "Back"] }),
    /note type changed/i,
  );
  assert.throws(
    () => commands.applyMappedNotes({ ...input, collectionId: "expired" }),
    /collection changed/i,
  );
  assert.throws(
    () => commands.applyMappedNotes({ ...input, deckId: 128 }),
    /deck no longer exists/i,
  );
  assert.deepEqual(commands.applyMappedNotes(input), { found: 1, detailsSaved: true });
  const receipt = await openAnkiImportLog(input.logPath);
  try {
    assert.equal(receipt.report.found, 1);
    assert.deepEqual(await receipt.rows("new", 0), [["A planet?", "Mercury"]]);
  } finally {
    await receipt.close();
  }
  assert.equal(commands.backupSummary(identity).current.notes, 1);
  core.invoke("Undo");
  assert.equal(commands.backupSummary(identity).current.notes, 0);

  using other = openCollection(join(temp, "Source", "collection.anki2"), {
    create: true,
    language: "en-US",
    allowSnapshotReaders: true,
  });
  const { ntid } = other.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = other.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Moon audio", "[sound:moon.mp3]"];
  other.invoke("AddNote", { note, deckId: "1" });
  writeFileSync(join(other.mediaDirectory, "moon.mp3"), "audio");
  const packagePath = join(temp, "deck.apkg");
  await writeDeckPackage({
    databasePath: other.databasePath,
    mediaDirectory: other.mediaDirectory,
    outputPath: packagePath,
  });
  const options = {
    with_scheduling: false,
    with_deck_configs: false,
    merge_notetypes: false,
    update_notes: 0,
    update_notetypes: 0,
  };
  const prepared = {
    ...identity,
    filename: "deck.apkg",
    kind: "deck" as const,
    path: packagePath,
    packageOptions: options,
    options,
    counts: { notes: 1 },
    logPath: join(temp, "apkg.pb"),
  };
  commands.commitPreparedFile(prepared);
  const deckResult = await openAnkiImportLog(prepared.logPath);
  try {
    assert.deepEqual(await deckResult.rows("new", 0), [["Moon audio", "[sound:moon.mp3]"]]);
  } finally {
    await deckResult.close();
  }
  assert.equal(readFileSync(join(core.mediaDirectory, "moon.mp3"), "utf8"), "audio");
  assert.throws(() => commands.commitPreparedFile(prepared), /EEXIST/);
  commands.commitPreparedFile({
    ...identity,
    kind: "mnemosyne",
    filename: "database.db",
    path,
    deckId: 1,
    destinationDeck: "Default",
    counts: { notes: 1 },
    logPath: join(temp, "mnemosyne.pb"),
  });
  assert.equal(commands.backupSummary(identity).current.notes, 2);
  const previous = commands.backupSummary(identity).retention;
  const settings = { ...previous, monthly: previous.monthly + 1 };
  commands.saveBackupSettings({ profile: identity.profile, previous, settings });
  assert.deepEqual(commands.backupSummary(identity).retention, settings);
  assert.throws(
    () =>
      commands.saveBackupSettings({
        profile: identity.profile,
        previous,
        settings: { ...previous, monthly: previous.monthly + 2 },
      }),
    /settings changed/,
  );
  const backups = commands.backupLocation().folder;
  commands.releaseCollectionForImport({ ...identity, backup: false });
  const backup = readdirSync(backups).find((name) => name.endsWith(".colpkg"));
  assert.ok(backup);
  assert.equal((await inspectAnkiPackage(join(backups, backup))).counts.notes, 2);
  assert.throws(() => core.query("SELECT 1"), /closed/);
  using reopened = openCollection(core.databasePath, { allowSnapshotReaders: true });
  const next = transferCommands(reopened, {
    profile: "Profile",
    collectionId: "next-session",
    release: () => reopened.close(),
  });
  assert.equal(next.transferContext().exportDirectory, temp);
  assert.equal(next.transferContext().importDirectory, "/examples/日本語");
  assert.deepEqual(
    JSON.parse(readFileSync(join(temp, "Profile", "orbit-transfer-directories.json"), "utf8")),
    { importDirectory: "/examples/日本語", exportDirectory: temp },
  );
  assert.throws(() => next.verifyImportCollection(identity), /collection changed/i);
});
