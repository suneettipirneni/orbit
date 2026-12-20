import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { containsReplicaData, stripReplicaFromSnapshot } from "@orbit/anki.js";
import { join } from "node:path";
import { foldAnkiName, openAnkiCollection } from "@orbit/anki.js/node";

assert.equal(foldAnkiName("Straße"), "strasse");
assert.equal(process.permission.has("child"), false);
// Exercise the shared SQL asset through the packaged wrapper before opening Anki.
const snapshot = new DatabaseSync(":memory:");
try {
  snapshot.exec("CREATE TABLE orbit_stream (id INTEGER)");
  assert.ok(containsReplicaData(snapshot));
  stripReplicaFromSnapshot(snapshot);
  assert.equal(containsReplicaData(snapshot), false);
} finally {
  snapshot.close();
}

const path = join(process.argv[1], "collection.anki2");
const collection = await openAnkiCollection(path, { create: true });
let receipt;
try {
  const basic = (await collection.noteTypes()).find((type) => type.name === "Basic");
  const note = await collection.addNote({
    noteTypeId: basic.id,
    deckId: 1,
    fields: { Front: "Star", Back: "Sun" },
  });
  await collection.schedulerDeck({ deckId: 1 });
  const card = await collection.schedulerQueue({ deckId: 1 });
  assert.equal(card.cardId, (await collection.findCards("nid:" + note.id))[0]);
  assert.match((await collection.renderCard(card.cardId, "answer")).html, /Sun/);
  receipt = await collection.schedulerGrade({
    deckId: 1,
    cardId: card.cardId,
    turn: card.turn,
    rating: 4,
    elapsedMs: 2300,
  });
  assert.equal(receipt.rating, 4);
} finally {
  await collection.close();
}
const reopened = await openAnkiCollection(path);
try {
  const log = await reopened.schedulerLog({ entries: [receipt] });
  assert.equal(log.entries[0].id, receipt.id);
} finally {
  await reopened.close();
}
console.log("Reviewed and reopened in packaged Node");
