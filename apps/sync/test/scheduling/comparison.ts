import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import type { CoreCollection } from "../../../../packages/anki-core/src/index.ts";
import { runStockAnki } from "../stock-anki.ts";
import type { Scenario } from "./seed.ts";

// Ignore local modification times, sync numbers and undo counters. Retain
// the *whole* schedule including FSRS memory, custom data, original deck
// and remaining steps. The deck protobuf contains daily counts and time.
// Compare history IDs and duration exactly, including after replay.
const cardFields = [
  "id",
  "nid",
  "did",
  "ord",
  "type",
  "queue",
  "due",
  "ivl",
  "factor",
  "reps",
  "lapses",
  "left",
  "odue",
  "odid",
  "flags",
  "data",
] as const;
export const queries = {
  cards: "SELECT " + cardFields.join(",") + " FROM cards ORDER BY id",
  reviews: "SELECT id,cid,ease,ivl,lastIvl,factor,time,type FROM revlog ORDER BY id",
  decks: "SELECT id,hex(common) FROM decks ORDER BY id",
};

export function snapshot(db: CoreCollection) {
  return {
    cards: db.query(queries.cards),
    reviews: db.query(queries.reviews),
    decks: db.query(queries.decks),
  };
}

export type Cycle = [ReturnType<typeof snapshot>, ReturnType<typeof snapshot>];

export function compareWithAnki(
  scenario: Scenario,
  plain: string,
  author: "node" | "simulator" | "macOS",
  cycle: Cycle,
) {
  const [graded, undone] = cycle;
  assert.equal(graded.reviews.length, 1);
  assert.equal(undone.reviews.length, 0);
  const [stamp, , ease, interval, , , elapsed] = graded.reviews[0];
  assert.equal(ease, scenario === "rollover" ? 1 : 4);
  assert(typeof stamp === "number" && stamp > 0);
  assert(typeof elapsed === "number" && elapsed >= 0 && elapsed <= 60_000);
  const path = plain.replace(/\.anki2$/, "-" + author + ".anki2");
  copyFileSync(plain, path);
  const expected = JSON.parse(
    runStockAnki(join(import.meta.dirname, "stock.py"), [path], {
      scenario,
      stamp,
      elapsed,
      queries,
    }),
  );
  assert.deepEqual(cycle, expected, scenario + " on " + author + " differs from stock Anki");

  // Prevent two engines accidentally agreeing on the default new-card
  // path because the fixture failed to activate its special behavior.
  const card = (field: (typeof cardFields)[number], state = graded) =>
    state.cards[0][cardFields.indexOf(field)];
  const data = JSON.parse(String(card("data")));
  if (scenario === "fsrs") assert(data.s > 0 && data.d > 0 && data.dr > 0);
  if (scenario === "custom") {
    assert.equal(card("ivl"), 17);
    assert.deepEqual(JSON.parse(data.cd), { interval: 17, source: "golden" });
  }
  if (scenario === "rollover") {
    assert.equal(card("queue"), 3, "learning card belongs to the interday queue");
    assert.equal(interval, 1);
  }
  if (scenario === "filtered" || scenario === "preview") {
    assert.equal(card("did"), 1);
    assert.equal(card("odid"), 0);
    assert.equal(card("odid", undone), 1, "undo returned the card to Practice");
    assert.equal(card("type"), scenario === "filtered" ? 2 : 0);
  }
}
