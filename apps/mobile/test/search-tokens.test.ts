import { deepEqual } from "node:assert/strict";
import test from "node:test";
import { searchTokens } from "../src/search-tokens.ts";

test("native search preserves quoted values and keeps the unfinished term editable", () => {
  const query = 'deck:"Natural history" -is:new tag:plot';
  const field = searchTokens(query, true);
  deepEqual(field.tokens, ['deck:"Natural history"', "-is:new"]);
  deepEqual(field.labels, ["Deck · Natural history", "Not State · New"]);
  deepEqual(field.text, "tag:plot");
  deepEqual(searchTokens(query, false).tokens, [...field.tokens, "tag:plot"]);
  deepEqual(searchTokens(query + " ", true).text, "");
});

test("native tokens leave free text, explicit logic, groups and unfinished quotes intact", () => {
  for (const query of [
    "is:new OR tag:plot",
    "deck:A (is:new or is:due)",
    'tag:"Day one',
    "name deck:B",
    "deck:",
  ]) {
    deepEqual(searchTokens(query, false), { tokens: [], labels: [], text: query });
  }
});

test("Time Machine tokens distinguish event filters from current card filters", () => {
  const { tokens, labels } = searchTokens(
    'change:Reviews steps:>1 -source:"Study set" is:new',
    false,
    true,
  );
  deepEqual(tokens, ["change:Reviews", "steps:>1", '-source:"Study set"', "is:new"]);
  deepEqual(labels, [
    "Change type · Reviews",
    "Event count > 1",
    "Not Source · Study set",
    "State · New",
  ]);
});
