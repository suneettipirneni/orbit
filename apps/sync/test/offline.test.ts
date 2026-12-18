import assert from "node:assert/strict";
import test from "node:test";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { fixture, grade } from "./fixture.ts";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";

function edit(db: CoreCollection, field: number, value: string) {
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[field] = value;
  db.invoke("UpdateNotes", { notes: [note] });
}

// Elapsed wall time is immaterial to a durable log. Force a backlog larger
// than several pages, with writes from both peers before either can upload.
test("offline changes survive repeated restarts, paged catch-up and a second outage", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  const server = await startRelay();
  config.url = server.url;
  const port = Number(new URL(config.url).port);
  await server.close();
  let a = connect(mac),
    b = connect(phone);
  const step = (peer: typeof a) => peer.step(false, AbortSignal.timeout(5000));
  grade(a.db, "easy");
  libraryCommands(b.db, "Phone").createDeck({ name: "Offline::Vocabulary" });
  for (let i = 1; i <= 180; i++) {
    edit(a.db, 0, "Question " + i);
    edit(b.db, 1, "Answer " + i);
    if (i % 60 === 0) {
      const before = [a.status(), b.status()];
      a.db.close();
      b.db.close();
      a = connect(mac);
      b = connect(phone);
      assert.deepEqual([a.status(), b.status()], before);
    }
  }
  for (const peer of [a, b]) {
    assert.equal(peer.status().pending, 181);
    await assert.rejects(step(peer));
    assert.equal(peer.status().pending, 181);
    assert.equal(peer.status().cursor, 0);
  }
  const second = await startRelay(port);
  await step(a);
  await step(b);
  assert(a.status().pending > 0 && b.status().pending > 0);
  await second.close();
  a.db.close();
  b.db.close();
  a = connect(mac);
  b = connect(phone);
  // Stay writable even when a partially uploaded prefix has been acknowledged.
  grade(a.db, "easy");
  edit(b.db, 1, "Final answer");
  await startRelay(port);
  const total = 364;
  for (let page = 0; page < 30; page++) {
    await step(a);
    await step(b);
    if (a.status().cursor === total && b.status().cursor === total) break;
  }
  for (const peer of [a, b]) {
    assert.deepEqual(peer.status(), { pending: 0, cursor: total, conflicts: 0 });
    assert.deepEqual(peer.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1"), [
      ["Question 180\x1fFinal answer"],
    ]);
    const library = libraryCommands(peer.db, "Profile").library();
    assert.equal(library.reviewed, 2);
    assert.equal(library.decks.find((d) => d.id === 1)?.new, 1);
    assert(library.decks.some((d) => d.name === "Vocabulary"));
  }
  for (const table of ["cards", "revlog", "decks", "notes"]) {
    const sql = "SELECT * FROM " + table + " ORDER BY id";
    assert.deepEqual(a.db.query(sql), b.db.query(sql));
  }
});
