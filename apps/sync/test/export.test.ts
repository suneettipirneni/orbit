import assert from "node:assert/strict";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { extractDatabase } from "../../../packages/anki-renderer/src/node/package/archive.ts";
import { writeCollectionPackage } from "../../../packages/anki-renderer/src/node/package/write-collection.ts";
import { fixture } from "./fixture.ts";

test("portable exports exclude replica state without changing the live outbox", async (t) => {
  const { mac, connect } = fixture(t);
  const peer = connect(mac);
  const nid = peer.db.query("SELECT min(id) FROM notes")[0][0];
  const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "New title";
  peer.db.invoke("UpdateNotes", { notes: [note] });
  peer.db.invoke("OrbitSync", {
    action: "editStudySet",
    edit: {
      op: "create",
      set: {
        id: "f5a9d8f2-cc90-4539-897b-12d30aca8ee0",
        name: "Private study set",
        refs: [{ note_guid: "portable", card_ord: 2 }],
      },
    },
  });
  const before = peer.pending();
  assert.equal(before.packets.length, 2);

  const outputPath = join(mac, "portable.colpkg");
  await writeCollectionPackage({ databasePath: peer.db.databasePath, outputPath });
  await using file = await open(outputPath);
  const path = join(mac, "export.sqlite");
  await extractDatabase(file, (await file.stat()).size, path, 16 * 1024 * 1024);
  using snapshot = new DatabaseSync(path, { readOnly: true });
  assert.deepEqual(
    snapshot.prepare("SELECT name FROM sqlite_schema WHERE name GLOB 'orbit_*'").all(),
    [],
  );
  assert.equal(
    snapshot.prepare("SELECT count(*) AS n FROM notes WHERE flds LIKE 'New title%'").get()?.n,
    1,
  );
  assert.deepEqual(peer.pending(), before);
});
