import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection, openMediaJournal } from "@orbit/anki-core";
import { maintenanceCommands } from "../../../packages/collection/src/native/maintenance/index.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { digest } from "../pairing/format.ts";
import { audio, seeded } from "./initial-media-fixture.ts";
import { devices } from "./media-fixture.ts";

test("the publishing device can recover its own original recording after cleanup", async (t) => {
  const { host, config, open } = await seeded(t);
  const name = "turn.mp3";
  const original = join(host, name);
  // Delete before the first media scan. The publisher has the working
  // file and a seed manifest, but has never received a packet with its bytes.
  {
    using db = openCollection(join(host, "..", "collection.anki2"));
    replica(db, config);
    const tools = maintenanceCommands(db);
    const recording = tools.mediaCheck().unused.find((item) => item.name === name);
    assert(recording);
    tools.trashUnused({ ids: [recording.id] });
    assert(!existsSync(original));
  }
  const sender = open(true);
  const page = await sender.step(false);
  assert.equal(page.pending, 0);
  assert.equal(page.cursor, 1);
  assert.deepEqual((await sender.conflicts(null, name)).entries, [
    { name, cursor: 1, previous: digest(audio), incoming: null },
  ]);
  await sender.close();
  // A later file at the same path belongs to a different edit.
  writeFileSync(original, "new version");
  const journal = openMediaJournal(host, config.key);
  const copy = await journal<{ name: string }>("recoverConflict", {
    cursor: 1,
    name,
    digest: digest(audio),
  });
  assert.deepEqual(readFileSync(join(host, copy.name)), audio);
  assert.equal(readFileSync(original, "utf8"), "new version");
});

test("an archive failure keeps the whole cleanup selection in place", async (t) => {
  const { host, config } = await seeded(t);
  using db = openCollection(join(host, "..", "collection.anki2"));
  replica(db, config);
  const tools = maintenanceCommands(db);
  const blocked = join(host, "..", "orbit-media", digest(audio));
  const selected = tools
    .mediaCheck()
    .unused.filter((item) => ["background.bin", "turn.mp3"].includes(item.name));
  assert.equal(selected.length, 2);
  // A preview must leave the private archive untouched. Simulate an
  // unwritable destination for the last file without changing its ID.
  assert(!existsSync(blocked));
  mkdirSync(blocked);
  assert.throws(
    () => tools.trashUnused({ ids: selected.map((item) => item.id) }),
    /Could not preserve attachment history/,
  );
  for (const item of selected) assert(existsSync(join(host, item.name)));
  assert.deepEqual(readFileSync(join(host, "turn.mp3")), audio);
});

test("cleaning the last working copy preserves both histories sharing its digest", async (t) => {
  const { mac, phone, open, config } = await devices(t);
  const names = ["first.mp3", "second.mp3"];
  const writer = open(mac);
  const reader = open(phone);
  for (const name of names) writeFileSync(writer.path(name), audio);
  await writer.step(false);
  await reader.step(false);

  // Both names point to one private object. Removing a name can never
  // authorize unlinking the bytes behind another history entry, even
  // when the second cleanup leaves no visible file with that digest.
  using db = openCollection(join(mac, "collection.anki2"));
  replica(db, config);
  const tools = maintenanceCommands(db);
  for (const name of names) {
    const file = tools.mediaCheck().unused.find((item) => item.name === name);
    assert(file);
    tools.trashUnused({ ids: [file.id] });
    await writer.step(false);
    await reader.step(false);
    assert(!existsSync(reader.path(name)));
  }
  await reader.close();

  const reopened = open(phone);
  const journal = openMediaJournal(join(phone, "collection.media"), config.key);
  for (const name of names) {
    const { entries } = await reopened.conflicts(null, name);
    assert.equal(entries.length, 1);
    const { cursor, previous } = entries[0];
    assert.equal(previous, digest(audio));
    const copy = await journal<{ name: string }>("recoverConflict", {
      cursor,
      name,
      digest: previous,
    });
    assert.deepEqual(readFileSync(reopened.path(copy.name)), audio);
  }
});
