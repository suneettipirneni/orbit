import assert from "node:assert/strict";
import test from "node:test";
import { validSidebarSearch } from "../src/browser-sidebar.ts";
import {
  coverGroups,
  coverOptions,
  defaultDeckArt,
  defaultTone,
  shuffleCover,
  validDeckArt,
} from "../src/deck-art.ts";
import {
  normalizePatch,
  parsePatch,
  patchBytes,
  patchLimit,
  writePatch,
} from "../src/study-sets.ts";
import { reviewChangeFor, retainedAnswerNotice } from "../src/study-review.ts";
import { movableTagBranches } from "../src/tag-catalog.ts";

test("sidebar searches require the fields for their specific term", () => {
  const base = { current: "tag:old", negate: false, join: "and" };
  const valid = (term: unknown) => validSidebarSearch({ ...base, term });
  for (const kind of ["tag", "deck", "note", "search"])
    assert.ok(valid({ kind, value: "Biology" }));
  assert.ok(valid({ kind: "field", note: "Basic", value: "Front" }));
  assert.ok(!valid({ kind: "field", value: "Front" }));
  const template = { kind: "template", note: "Basic", ordinal: 0 };
  for (const ordinal of [0, 65535]) assert.ok(valid({ ...template, ordinal }));
  for (const ordinal of [-1, 65536, 0.1, "0", undefined])
    assert.ok(!valid({ ...template, ordinal }));
  for (const term of [null, {}, true, { kind: "tag" }, { kind: "other", value: "x" }])
    assert.ok(!valid(term));
  for (const override of [{ current: 5 }, { join: "not" }, { negate: 1 }])
    assert.ok(!validSidebarSearch({ ...base, term: template, ...override }));
});

test("a tag move deduplicates nested branches and cannot move a branch into itself", () => {
  assert.deepEqual(movableTagBranches(["Bio", "Bio::DNA", "Bio", "Other::A"], "Other"), ["Bio"]);
  assert.deepEqual(movableTagBranches(["Bio", "Other"], "Bio::DNA"), []);
  assert.deepEqual(movableTagBranches(["Bio::b"], "Bio::bee"), []);
  assert.deepEqual(movableTagBranches(["Bio::DNA::RNA", "Bio::DNA"], ""), ["Bio::DNA"]);
});

test("deck art keeps the original root color, and a shuffled preview preserves the chosen symbol", () => {
  const cases = {
    Math: "teal",
    "Science::Optics": "rose",
    日本語: "teal",
    Café: "amber",
    "CAFE\u0301::Vocab": "amber",
    "🌍": "iris",
  };
  for (const [path, tone] of Object.entries(cases)) assert.equal(defaultTone(path), tone);
  const art = {
    ...defaultDeckArt("iris"),
    symbol: coverGroups.find((g) => g.field === "symbol")!.choices[1],
  };
  for (const group of coverGroups) {
    const options = coverOptions(group, art);
    assert.equal(options.length, group.choices.length);
    assert.deepEqual(
      options.filter((o) => o.selected).map((o) => o.option),
      [art],
    );
    for (const { choice, option, name } of options) {
      assert.deepEqual(option, { ...art, [group.field]: choice });
      assert.ok(name && validDeckArt(option));
    }
  }
  const shuffled = shuffleCover(art);
  assert.ok(validDeckArt(shuffled));
  assert.notEqual(shuffled.tone, art.tone);
  assert.equal(shuffled.symbol, art.symbol);
  assert.ok(!validDeckArt({ ...shuffled, lettering: "obsolete" }));
});

test("patches preserve sibling identity, collapse duplicate refs and opt into exact suspension", () => {
  const card = { note_guid: "  specimen  ", card_ord: 0, suspended: true };
  const siblings = [card, { ...card, card_ord: 1, suspended: false }, card];
  const exact = parsePatch(writePatch(siblings, true));
  assert.deepEqual(exact, [
    { ...card, note_guid: "specimen" },
    { ...card, note_guid: "specimen", card_ord: 1, suspended: false },
  ]);
  assert.deepEqual(
    parsePatch(writePatch(siblings)),
    exact.map((row) => ({ ...row, suspended: false })),
  );
  assert.throws(
    () => normalizePatch([card, { ...card, note_guid: "specimen", suspended: false }]),
    /Conflicting/,
  );
  for (const invalid of [
    null,
    { ...card, card_ord: -1 },
    { ...card, card_ord: 0.5 },
    { ...card, suspended: 1 },
    { ...card, note_guid: " " },
  ])
    assert.throws(() => normalizePatch([invalid]), /Invalid card/);
  assert.throws(() => normalizePatch(Array(patchLimit + 1)), /50,000/);
  assert.throws(() => parsePatch("ø".repeat(patchBytes / 2 + 1)), /10 MB/);
  assert.throws(
    () => parsePatch(JSON.stringify({ ...JSON.parse(writePatch([card])), version: 2 })),
    /Share Tools/,
  );
});

test("the review prompt distinguishes a changed card, a new queue head and a finished queue", () => {
  assert.equal(reviewChangeFor(1, 1), "updated");
  assert.equal(reviewChangeFor("1", "2"), "advanced");
  assert.equal(reviewChangeFor(1), "finished");
  assert.match(retainedAnswerNotice(1), /^1 answer saved/);
  assert.match(retainedAnswerNotice(2), /^2 answers saved/);
});
