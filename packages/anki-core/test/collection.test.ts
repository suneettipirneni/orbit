import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "../src/index.ts";

test("Node creates, renders, grades, undoes and reopens a real Anki collection", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "orbit-native-collection-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  assert.throws(() => openCollection(path), /ENOENT/);
  const col = openCollection(path, { create: true, language: "en-US" });
  try {
    const { ntid } = col.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const note = col.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["Path around a star?", "Orbit"];
    col.invoke("AddNote", { note, deckId: "1" });
    const { cards } = col.invoke<{
      cards: { card: { id: string }; states: { current: object; good: object }; queue: string }[];
    }>("GetQueuedCards", { fetchLimit: 1 });
    const { card, states, queue } = cards[0];
    assert.equal(typeof card.id, "string");
    assert.equal(queue, "NEW");
    assert.match(
      JSON.stringify(col.invoke("RenderExistingCard", { cardId: card.id })),
      /Path around a star/,
    );
    const answer = {
      cardId: card.id,
      currentState: states.current,
      newState: states.good,
      rating: "GOOD",
      answeredAtMillis: String(Date.now()),
      millisecondsTaken: 1200,
    };
    col.invoke("AnswerCard", answer);
    assert.deepEqual(col.query("SELECT ease, time FROM revlog WHERE cid = ?", [Number(card.id)]), [
      [3, 1200],
    ]);
    col.invoke("Undo");
    assert.deepEqual(col.query("SELECT count(*) FROM revlog"), [[0]]);
    col.invoke("Redo");
    assert.throws(() => col.invoke("NotAnAnkiMethod"), /Unknown Anki method/);
    assert.throws(() => col.invoke("GetCard", { cid: "9223372036854775807" }), {
      code: "ANKI_NOT_FOUND_ERROR",
    });
    const deck = col.invoke<{ json: string }>("GetDeckLegacy", { did: "1" });
    assert.equal(JSON.parse(Buffer.from(deck.json, "base64").toString()).id, 1);
    assert(col.invokeRaw("SchedTimingToday", Buffer.alloc(0)).length > 0);
  } finally {
    col.close();
  }
  col.close();
  assert.throws(() => col.query("SELECT 1"), /closed/);
  const reopened = openCollection(path);
  try {
    assert.deepEqual(reopened.query("SELECT ease FROM revlog"), [[3]]);
  } finally {
    reopened.close();
  }
});

test("encoding a review image changes only the actual source attribute", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "orbit-review-image-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  using col = openCollection(join(directory, "collection.anki2"), { create: true });
  const prefix = '<img alt=" src=decoy.png" title="night sky.png" data-src="other.png" src = "';
  const { val } = col.invoke<{ val: string }>("EncodeIriPaths", {
    val: prefix + 'night sky.png">',
  });
  assert.equal(val, prefix + 'night%20sky.png">');
});
