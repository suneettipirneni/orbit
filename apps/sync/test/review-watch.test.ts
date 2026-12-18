import assert from "node:assert/strict";
import test from "node:test";
import { reviewDependencies } from "../../../packages/anki-renderer/src/node/study/dependencies.ts";
import { sharedPreset } from "./preset-fixture.ts";

test("a revealed answer follows its own records and the home deck's preset", async (t) => {
  const { a, custom, remove } = await sharedPreset(t);
  const [[card, note, type]] = a.db.query(
    "SELECT c.id,c.nid,n.mid FROM cards c JOIN notes n ON n.id=c.nid WHERE c.did=1 LIMIT 1",
  );
  const { affected } = reviewDependencies(a.db, String(card));
  for (const key of [
    `cards:[${card}]`,
    `notes:[${note}]`,
    `notetypes:[${type}]`,
    `templates:[${type},0]`,
    `fields:[${type},1]`,
    `deck_config:[${custom}]`,
    'config:["collapseTime"]',
    "config",
    "collection",
  ])
    assert.equal(affected([key]), true, key);

  // Counts and display names change this row without changing the schedule.
  assert.equal(
    affected([
      "decks:[1]",
      "cards:[0]",
      "notes:[0]",
      `templates:[${type}0,0]`,
      "fields:[0,1]",
      "deck_config:[1]",
    ]),
    false,
  );
  remove(a);
  assert.equal(affected(["decks:[1]"]), true);
});

test("portable and local lookups agree while a card is borrowed by another deck", async (t) => {
  const { a, id, custom } = await sharedPreset(t);
  const [[card, guid, ord, home]] = a.db.query(
    "SELECT c.id,n.guid,c.ord,d.name FROM cards c JOIN notes n ON n.id=c.nid JOIN decks d ON d.id=c.did WHERE c.did=1 LIMIT 1",
  );
  // Reproduce a filtered deck's temporary assignment without running a
  // scheduler session. The temporary deck has a different preset.
  a.db.query("UPDATE cards SET odid=did,did=? WHERE id=?", [id, Number(card)]);
  const { affected } = reviewDependencies(a.db, String(card));
  assert.equal(affected([`deck_config:[${custom}]`]), true);
  assert.equal(affected(["deck_config:[1]"]), false);

  const ref = { note_guid: String(guid), card_ord: Number(ord) };
  const local = a.db.invoke<{ cards: { deck: string; ref: typeof ref }[] }>("OrbitSync", {
    action: "studyCards",
    ids: [String(card)],
  });
  assert.equal(local.cards.length, 1);
  assert.equal(local.cards[0].deck, home);
  assert.deepEqual(local.cards[0].ref, ref);
  const lookup = (card_ord: number) =>
    a.db.invoke("OrbitSync", { action: "studyCards", refs: [{ ...ref, card_ord }] });
  assert.deepEqual(lookup(ref.card_ord), local);
  assert.deepEqual(lookup(999), { cards: [] });
});
