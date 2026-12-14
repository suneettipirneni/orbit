import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { noteRevision } from "../../../packages/collection/src/editor-source.ts";
import { organizeCommands } from "../../../packages/collection/src/native/decks/organize.ts";
import { noteCommands } from "../../../packages/collection/src/native/editor/notes.ts";
import { fixture } from "./fixture.ts";

function edit(db: CoreCollection, title: string) {
  const id = Number(db.query("SELECT min(id) FROM notes")[0][0]);
  const note = db.invoke<{ guid: string; notetypeId: string; fields: string[]; tags: string[] }>(
    "GetNote",
    { nid: id },
  );
  const { vals } = db.invoke<{ vals: string[] }>("GetFieldNames", { ntid: note.notetypeId });
  const revision = noteRevision(
    {
      id,
      guid: note.guid,
      modelId: Number(note.notetypeId),
      values: note.fields,
      tags: note.tags,
    },
    vals,
  );
  return {
    commandId: randomBytes(16).toString("hex"),
    noteId: id,
    revision,
    fields: [title, ...note.fields.slice(1)],
    tags: "science",
  };
}

function rename(decks: ReturnType<typeof organizeCommands>, name: string) {
  const { ticket } = decks.organizeDeckOptions({ deckId: 1 });
  return { ticket, name, parentId: null, parentPath: "" };
}

test("a lost reply after a peer edit and restart returns the original result without writing", async (t) => {
  const { mac, phone, connect, startRelay, config } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac),
    b = connect(phone);
  const decks = organizeCommands(a.db);
  const draft = edit(a.db, "Plant"),
    move = rename(decks, "Botany");
  noteCommands(a.db).saveNote(draft);
  assert.equal(decks.organizeDeck(move).path, "Botany");
  assert.equal((await a.step(false, AbortSignal.timeout(5000))).pending, 0);
  await b.step(false, AbortSignal.timeout(5000));

  // Only the edited content crosses the wire. The other device cannot
  // issue a receipt for a command submitted on this Mac.
  const peer = organizeCommands(b.db);
  assert.equal(noteCommands(b.db).saveNoteResult(draft), false);
  assert.equal(peer.organizeDeckResult(move), null);
  assert.equal(peer.organizeDeckOptions({ deckId: 1 }).path, "Botany");
  noteCommands(b.db).saveNote(edit(b.db, "Fern"));
  peer.organizeDeck(rename(peer, "Biology"));
  assert.equal((await b.step(false, AbortSignal.timeout(5000))).pending, 0);
  await a.step(false, AbortSignal.timeout(5000));
  a.db.close();

  const reopened = connect(mac);
  const notes = noteCommands(reopened.db),
    manager = organizeCommands(reopened.db);
  assert.equal(notes.saveNoteResult(draft), true);
  assert.equal(notes.saveNote(draft), null);
  const result = { path: "Botany", canUndo: false };
  assert.deepEqual(manager.organizeDeckResult(move), result);
  assert.deepEqual(manager.organizeDeck(move), result);
  assert.throws(() => notes.saveNote({ ...draft, tags: "different" }));
  assert.throws(() => manager.organizeDeck({ ...move, name: "different" }));
  assert.throws(
    () => notes.saveNote({ ...draft, commandId: randomBytes(16).toString("hex") }),
    /note changed/,
  );
  assert.equal(manager.organizeDeckOptions({ deckId: 1 }).path, "Biology");
  assert.equal(
    reopened.db.invoke<{ fields: string[] }>("GetNote", { nid: draft.noteId }).fields[0],
    "Fern",
  );
  assert.equal(reopened.status().pending, 0);
});

for (const table of ["orbit_edit_commands", "orbit_outbox"]) {
  test("ignoring an insert into " + table + " rolls back the entire edit", (t) => {
    const { mac, connect } = fixture(t);
    const { db } = connect(mac);
    const notes = noteCommands(db),
      decks = organizeCommands(db);
    const draft = edit(db, "Plant"),
      move = rename(decks, "Botany");
    const snapshot = () =>
      ["notes", "cards", "decks", "orbit_edit_commands", "orbit_shadow", "orbit_outbox"].map(
        (name) => db.query("SELECT * FROM " + name),
      );
    const before = snapshot();
    db.query(
      "CREATE TEMP TRIGGER missed BEFORE INSERT ON " + table + " BEGIN SELECT RAISE(IGNORE); END",
    );
    assert.throws(() => notes.saveNote(draft));
    assert.throws(() => decks.organizeDeck(move));
    assert.deepEqual(snapshot(), before);
    assert.equal(notes.saveNoteResult(draft), false);
    assert.equal(decks.organizeDeckResult(move), null);
    db.query("DROP TRIGGER missed");
    notes.saveNote(draft);
    decks.organizeDeck(move);
    assert.equal(notes.saveNoteResult(draft), true);
    assert.equal(decks.organizeDeckResult(move)?.path, "Botany");
  });
}
