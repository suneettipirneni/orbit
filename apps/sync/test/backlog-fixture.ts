import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection, type CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { importDeck } from "./import-fixture.ts";

// Both profiles start with the same cards, timestamps and scheduler state.
// Populate the closed seed before enabling the native capture hook.
export function studySeed(mac: string, phone: string, count: number) {
  const path = join(mac, "collection.anki2");
  {
    using db = openCollection(path);
    importDeck(db, mac, count, 1);
  }
  copyFileSync(path, join(phone, "collection.anki2"));
}

// Populate only the returning reader before Orbit capture is enabled.
// Use Anki's original statistics path so the benchmark reproduces the
// local-only cache write made by earlier builds on every imported card.
export function cacheReviewTimes(phone: string, count: number) {
  using db = openCollection(join(phone, "collection.anki2"));
  const cards = importedCards(db);
  assert.equal(cards.length, count);
  for (const [cid] of cards) db.invoke("CardStats", { cid });
  assert.deepEqual(
    db.query(`SELECT count(*) FROM cards c JOIN notes n ON c.nid=n.id
      WHERE n.flds LIKE 'Planet %' AND json_extract(c.data,'$.lrt')=0`),
    [[count]],
  );
}

export function answer(db: CoreCollection, cardId: unknown, at: number) {
  const states = db.invoke<{ current: object; good: object }>("GetSchedulingStates", {
    cid: cardId,
  });
  const pressed = performance.now();
  db.invoke("AnswerCard", {
    cardId,
    currentState: states.current,
    newState: states.good,
    rating: "GOOD",
    answeredAtMillis: String(at),
    millisecondsTaken: 1000,
  });
  return performance.now() - pressed;
}

function importedCards(db: CoreCollection) {
  return db.query(
    "SELECT c.id FROM cards c JOIN notes n ON c.nid=n.id WHERE n.flds LIKE 'Planet %' ORDER BY c.id",
  );
}

export function reviewBacklog(db: CoreCollection, count: number, end = Date.now()) {
  const cards = importedCards(db);
  assert.equal(cards.length, count);
  const start = end - count * 1000;
  for (const [i, [cid]] of cards.entries()) answer(db, cid, start + i * 1000);
  return (peer: CoreCollection) => {
    // The last timed page can contain an extra live grade whose undo
    // lands on the next page. Verify this workload by its own card IDs
    // now, then check all history again after both queues are drained.
    assert.deepEqual(
      peer.query(`SELECT count(*),count(DISTINCT c.id)
      FROM revlog r JOIN cards c ON c.id=r.cid JOIN notes n ON n.id=c.nid
      WHERE n.flds LIKE 'Planet %' AND r.ease=3 AND c.reps=1`),
      [[count, count]],
    );
  };
}

export function editBacklog(db: CoreCollection, count: number) {
  const [[nid]] = db.query("SELECT max(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  for (let i = 1; i <= count; i++) {
    note.fields[1] = "Offline revision " + i;
    db.invoke("UpdateNotes", { notes: [note] });
  }
  return (peer: CoreCollection) =>
    assert.deepEqual(peer.query("SELECT flds FROM notes WHERE id=?", [nid]), [
      [note.fields.join("\x1f")],
    ]);
}
