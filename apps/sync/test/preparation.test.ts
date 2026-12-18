import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import test from "node:test";
import { fixture, grade } from "./fixture.ts";
import { importDeck, imported, staged } from "./import-fixture.ts";

test("local study and editing can interrupt final preparation without exposing a partial deck", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const count = 2048;
  let edited = false;
  const a = connect(mac, async (work) => {
    const result = work();
    if (result.preparing && !result.waiting && !edited) {
      // Editing an imported row between slices invalidates the clean-echo
      // shortcut. Its new local value must survive the older import receipt.
      const [[nid]] = a.db.query("SELECT min(id) FROM notes WHERE flds LIKE 'Planet %'");
      const note = a.db.invoke<{ fields: string[] }>("GetNote", { nid });
      note.fields[1] = "Edited while preparing";
      a.db.invoke("UpdateNotes", { notes: [note] });
      assert.equal(a.status().pending, 2);
      edited = true;
    }
    return result;
  });
  let b = connect(phone, async (work) => {
    const result = work();
    if (result.preparing && !result.waiting) {
      assert.equal(imported(b.db), 0);
      assert.deepEqual(result.changed, []);
      // Save a real grade, then simulate losing the in-memory job.
      grade(b.db, "good");
      throw Error("suspend after grade");
    }
    return result;
  });
  importDeck(a.db, mac, count, 4);
  const signal = () => AbortSignal.timeout(10000);
  for (let part = 0; part < 40; part++) {
    const {
      changes: [row],
    } = await a.exchange(signal());
    await a.applyCooperatively(row.cursor, row);
    if (row.verdict === "staged") {
      await b.applyCooperatively(row.cursor, row);
      continue;
    }
    assert.equal(row.verdict, "accepted");
    assert(edited);
    assert.equal(a.status().pending, 1);
    await assert.rejects(b.applyCooperatively(row.cursor, row), /suspend after grade/);
    const before = { cursor: row.cursor - 1, pending: 1, conflicts: 0 };
    assert.deepEqual(b.status(), before);
    b.db.close();
    b = connect(phone);
    assert.deepEqual(b.status(), before);
    assert.equal(staged(b.db), row.cursor - 1);
    assert.equal(imported(b.db), 0);
    assert.deepEqual(b.db.query("SELECT ease FROM revlog"), [[3]]);
    assert.throws(() =>
      b.db.invoke("OrbitSync", { action: "continueApply", cursor: row.cursor, id: row.id }),
    );

    // A stale approval must fail even on the bulk path. Inject a different
    // locally known predecessor, then restore the original fixture.
    const [[key]] = a.db.query("SELECT resource FROM orbit_versions LIMIT 1");
    b.db.query("INSERT INTO orbit_versions VALUES(?, 'different')", [key]);
    await assert.rejects(b.applyCooperatively(row.cursor, row), /UNIQUE/);
    assert.deepEqual(b.status(), before);
    assert.equal(imported(b.db), 0);
    assert.equal(staged(b.db), row.cursor - 1);
    b.db.query("DELETE FROM orbit_versions WHERE resource=?", [key]);
    const receipt = await b.applyCooperatively(row.cursor, row);
    assert.equal(receipt.changed.filter((k) => k.startsWith("cards:")).length, count);
    assert.equal(staged(b.db), 0);
    assert.equal(imported(b.db), count);
    assert.deepEqual((await b.applyCooperatively(row.cursor, row)).changed, []);
    break;
  }
  assert(edited);
  for (const peer of [a, b, a, b]) await peer.step(false, signal());
  for (const peer of [a, b]) {
    assert.equal(peer.status().pending, 0);
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
    assert.deepEqual(
      peer.db.query("SELECT count(*) FROM notes WHERE flds LIKE '%Edited while preparing'"),
      [[1]],
    );
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_shadow"), [[0]]);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_proposals"), [[0]]);
  }
  assert.deepEqual(a.status(), b.status());
});

test("a bulk import agrees with row-by-row replay including a pending deck name collision", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const sender = connect(mac);
  importDeck(sender.db, mac, 512, 12);

  // Fork the same closed replica including its optimistic deck and queue.
  const original = connect(phone);
  libraryCommands(original.db, "iOS").createDeck({ name: "Astronomy" });
  original.db.close();
  const copy = join(phone, "..", "reference");
  cpSync(phone, copy, { recursive: true });
  const stagedPeer = connect(phone),
    reference = connect(copy);

  while (sender.status().pending) {
    const {
      changes: [row],
    } = await sender.exchange(AbortSignal.timeout(5000));
    const own = await sender.applyCooperatively(row.cursor, row);
    assert.deepEqual(own.changed, []);
    const actual = await stagedPeer.applyCooperatively(row.cursor, row);
    const expected = reference.apply(row.cursor, row);
    assert.equal(actual.conflict, expected.conflict);
    assert.deepEqual(actual.changed.sort(), expected.changed.sort());
  }
  assert.equal(imported(stagedPeer.db), 512);
  assert.equal(stagedPeer.status().pending, 1);
  assert.deepEqual(stagedPeer.status(), reference.status());
  for (const table of [
    "notes",
    "cards",
    "decks",
    "orbit_shadow",
    "orbit_proposals",
    "orbit_versions",
    "orbit_received",
  ]) {
    const sql = "SELECT * FROM " + table + " ORDER BY 1,2";
    assert.deepEqual(stagedPeer.db.query(sql), reference.db.query(sql), table);
  }
});
