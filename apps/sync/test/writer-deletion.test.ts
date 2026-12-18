import assert from "node:assert/strict";
import test from "node:test";
import { deleteDeckCommands } from "../../../packages/collection/src/native/decks/delete.ts";
import { filteredCommands } from "../../../packages/collection/src/native/decks/filtered.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { answer, fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";

// The phone may have finished studying hours ago. Once the Mac catches
// up, a delete based on the old dialog would look current to the relay.
// The local confirmation has to protect the time before submission.
for (const change of ["grade", "edit"]) {
  test("a downloaded " + change + " invalidates the open deck deletion preview", async (t) => {
    const { db, owner, peer } = await auditPair(fixture(t));
    const commands = deleteDeckCommands(db);
    const { ticket } = commands.previewDeleteDeck({ deckId: 1 });
    const [[cid, nid]] = peer.db.query("SELECT id,nid FROM cards ORDER BY id");
    if (change === "grade") answer(peer.db, cid, "GOOD", Date.now(), 850);
    else {
      const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
      note.fields[1] = "Corrected answer";
      peer.db.invoke("UpdateNotes", { notes: [note] });
    }
    await checkReplicas([peer, owner], 0);
    const before = snapshot(db);
    assert.throws(() => commands.deleteDeck({ ticket }), /changed/);
    assert.deepEqual(snapshot(db), before);
    assert.equal(owner.status().pending, 0);
  });
}

// home branch -> child -> card temporarily in the filter
// Removing the filter returns the card. Removing home deletes it.
// Both operations must undo back to the original two deck references.
for (const target of ["home", "filter"]) {
  test(
    "delete the " + target + " while a filtered deck holds a graded card and undo",
    async (t) => {
      const { db, peer, audit, owner } = await auditPair(fixture(t));
      const library = libraryCommands(db, "Study");
      const home = library.createDeck({ name: "Space" }).id;
      const child = library.createDeck({ name: "Space::Stars" }).id;
      const [[cid, nid]] = db.query("SELECT id,nid FROM cards ORDER BY id");
      db.invoke("SetDeck", { deckId: child, cardIds: [cid] });
      answer(db, cid, "EASY", Date.now(), 900);
      const filters = filteredCommands(db);
      const filter = filters.buildFilter({
        ...filters.filteredOptions({ deckId: 0 }).draft,
        name: "Practice",
        reschedule: true,
        terms: [{ search: "deck:Space", limit: 10, order: 0 }],
      }).id;
      await checkReplicas([owner, peer], 0);
      const cards = () => peer.db.query("SELECT did,odid,reps FROM cards WHERE nid=?", [nid]);
      assert.deepEqual(cards(), [[filter, child, 1]]);
      const history = peer.db.query("SELECT * FROM revlog");
      const commands = deleteDeckCommands(db);
      const removingHome = target === "home";
      const preview = commands.previewDeleteDeck({ deckId: removingHome ? home : filter });
      assert.deepEqual(
        [preview.deletedCards, preview.deletedNotes, preview.lentCards, preview.returnedCards],
        removingHome ? [1, 1, 1, 0] : [0, 0, 0, 1],
      );
      await audit(() => commands.deleteDeck(preview));
      assert.deepEqual(cards(), removingHome ? [] : [[child, 0, 1]]);
      await audit(() => commands.undoDeleteDeck(preview));
      assert.deepEqual(cards(), [[filter, child, 1]]);
      assert.deepEqual(peer.db.query("SELECT * FROM revlog"), history);
    },
  );
}

// If the other session is still offline, there is no new information
// with which to invalidate the preview. The relay must order the two
// submissions and reject the stale one, including its dependent rows.
for (const first of ["grade", "delete"]) {
  test(
    "offline deck deletion competes with a grade, " + first + " reaches the relay first",
    async (t) => {
      const { db, owner, peer } = await auditPair(fixture(t));
      const { id } = libraryCommands(db, "Study").createDeck({ name: "Space" });
      const [[cid, nid]] = db.query("SELECT id,nid FROM cards ORDER BY id");
      db.invoke("SetDeck", { deckId: id, cardIds: [cid] });
      await checkReplicas([owner, peer], 0);
      const commands = deleteDeckCommands(db);
      commands.deleteDeck(commands.previewDeleteDeck({ deckId: id }));
      answer(peer.db, cid, "GOOD", Date.now(), 850);
      const graded = first === "grade";
      await checkReplicas(graded ? [peer, owner] : [owner, peer], 1);
      assert.deepEqual(db.query("SELECT id FROM decks WHERE id=?", [id]), graded ? [[id]] : []);
      assert.deepEqual(db.query("SELECT id FROM notes WHERE id=?", [nid]), graded ? [[nid]] : []);
      assert.deepEqual(
        db.query("SELECT did,reps FROM cards WHERE id=?", [cid]),
        graded ? [[id, 1]] : [],
      );
      assert.deepEqual(db.query("SELECT ease FROM revlog WHERE cid=?", [cid]), graded ? [[3]] : []);
    },
  );
}

test("a grade outside the branch leaves its confirmation valid", async (t) => {
  const { db, owner, peer, audit } = await auditPair(fixture(t));
  const { id } = libraryCommands(db, "Study").createDeck({ name: "Space" });
  const [[selected], [other]] = db.query("SELECT id FROM cards ORDER BY id");
  db.invoke("SetDeck", { deckId: id, cardIds: [selected] });
  await checkReplicas([owner, peer], 0);
  const commands = deleteDeckCommands(db);
  const preview = commands.previewDeleteDeck({ deckId: id });
  answer(peer.db, other, "GOOD", Date.now(), 850);
  await checkReplicas([peer, owner], 0);
  await audit(() => commands.deleteDeck(preview));
  assert.deepEqual(peer.db.query("SELECT id FROM cards WHERE reps=1"), [[other]]);
});

// A reverse card can live outside the branch that owns its sibling.
// Matching by text prefix ("Art" vs "Artifacts") or counting every
// touched note as deleted would both overstate this confirmation.
test("a sibling outside the branch keeps the note and its review", async (t) => {
  const { db, peer, owner, audit } = await auditPair(fixture(t));
  const library = libraryCommands(db, "Study");
  const home = library.createDeck({ name: "Art" }).id;
  const other = library.createDeck({ name: "Artifacts" }).id;
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", {
    val: "Basic (and reversed card)",
  });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Artist", "Painting"];
  const { noteId } = db.invoke<{ noteId: string }>("AddNote", { note, deckId: home });
  const [[cid]] = db.query("SELECT id FROM cards WHERE nid=? AND ord=1", [noteId]);
  db.invoke("SetDeck", { cardIds: [cid], deckId: other });
  answer(db, cid, "GOOD", Date.now(), 600);
  await checkReplicas([owner, peer], 0);
  const commands = deleteDeckCommands(db);
  const preview = commands.previewDeleteDeck({ deckId: home });
  assert.deepEqual([preview.deletedNotes, preview.deletedCards], [0, 1]);
  const item = db.invoke<{ deleted: number }>("OrbitSync", {
    action: "deletionPreview",
    target: "note",
    id: String(noteId),
  });
  assert.equal(item.deleted, 2);
  await audit(() => commands.deleteDeck(preview));
  assert.deepEqual(peer.db.query("SELECT id,did,reps FROM cards WHERE nid=?", [noteId]), [
    [cid, other, 1],
  ]);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog WHERE cid=?", [cid]), [[3]]);
});
