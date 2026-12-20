import assert from "node:assert/strict";
import test from "node:test";
import { initialSelection, reviewRows } from "../src/study-set-rows.ts";

const refs = [0, 1, 2, 3, 4].map((card_ord) => ({ note_guid: "shared", card_ord }));
const set = { name: "Clozes", refs };
const cards = [3, 0, 2, 1, 3].map((ordinal, i) => ({
  id: String(i),
  title: "Title",
  deck: "Deck",
  suspended: ordinal === 1,
  ref: refs[ordinal],
}));

test("portable sets preserve cloze order and exclude ambiguous and missing cards", () => {
  const rows = reviewRows(set, cards);
  assert.deepEqual(
    rows.map((r) => r.status),
    ["Active", "Suspended", "Active", "Multiple matches", "Missing"],
  );
  assert.deepEqual(
    [...initialSelection({ set, rows, incoming: false, selection: false })],
    ["1", "3", "2"],
  );
});
test("patches preselect only cards that will become active", () => {
  const rows = reviewRows(
    set,
    cards,
    refs.map((ref) => ({ ...ref, suspended: ref.card_ord === 0 })),
  );
  assert.deepEqual(
    rows.map((r) => r.status),
    ["Suspend", "Unsuspend", "Already matches", "Multiple matches", "Missing"],
  );
  assert.deepEqual([...initialSelection({ set, rows, incoming: true, selection: false })], ["3"]);
});
