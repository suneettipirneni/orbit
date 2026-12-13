import assert from "node:assert/strict";
import test from "node:test";
import {
  chipLabel,
  completeTerm,
  completionTarget,
  removeSearchTerm,
  searchParts,
  searchSuggestions,
  searchTerms,
} from "../../web/src/components/card-browser/search-query.ts";

test("joins and groups wrap with their operands without interpreting quoted operators", () => {
  const query = '("deck:A OR B" or deck:C) -(is:new AND tag:survey) note:"unfinished';
  const { parts, prefix } = searchParts(query, searchTerms(query), "term");
  assert.deepEqual(
    parts.map((p) => [p.join?.label, p.open, p.close]),
    [
      [undefined, "(", ""],
      ["OR", "", ")"],
      ["AND", "-(", ""],
      ["AND", "", ")"],
    ],
  );
  assert.equal(query.slice(prefix), 'note:"unfinished');
  const { from, to } = chipLabel(query, parts[0].term);
  assert.equal(query.slice(from, to), "A OR B");
  assert.equal(searchParts(query, searchTerms(query), "query").prefix, 0);
});

test("chip removal prunes adjoining operators and empty negated groups", () => {
  for (const [query, expected] of [
    ['("deck:A OR B" OR is:new) tag:survey', '("deck:A OR B") tag:survey'],
    ["-(is:new) AND deck:C", "deck:C"],
    ["tag:x OR (is:new AND deck:C)", "tag:x OR (deck:C)"],
    ["tag:x OR (-(is:new))", "tag:x"],
  ]) {
    const term = searchTerms(query).find((t) => t.key === "is");
    assert.ok(term);
    assert.equal(removeSearchTerm(query, term), expected);
  }
});

function target(query: string, caret = query.length) {
  const result = completionTarget(query, searchTerms(query), caret);
  assert.ok(result);
  return result;
}

test("search offsets preserve quoted, escaped, negated and nested Anki terms", () => {
  const query = String.raw`🌱 ("deck:Natural history" OR -tag:plot\_1) note:"Basic (and reversed card)" prop:reps>3 a\:b`;
  const terms = searchTerms(query);
  assert.deepEqual(
    terms
      .filter((term) => term.key)
      .map(({ key, valueStart, end }) => [key, query.slice(valueStart, end)]),
    [
      ["deck", 'Natural history"'],
      ["tag", "plot\\_1"],
      ["note", '"Basic (and reversed card)"'],
      ["prop", "reps>3"],
    ],
  );
  assert.equal(terms[1].start, query.indexOf('"deck'));
  assert.equal(completionTarget(query, terms, terms[1].start), undefined);
});

test("completing a value replaces just the current term and keeps literal special characters", () => {
  const query = 'Moss (-deck:"Old deck" OR is:new) tag:other';
  const t = target(query, query.indexOf("Old") + 1);
  const [item] = searchSuggestions(t, ["Elsewhere", 'Old "oak"::A_B*']);
  assert.equal(item.label, 'Old "oak"::A_B*');
  assert.equal(
    query.slice(0, t.start) + completeTerm(query, t, item) + query.slice(t.end),
    String.raw`Moss (-deck:"Old \"oak\"::A\_B\*" OR is:new) tag:other`,
  );
  const unfinished = target('deck:"natural hi');
  assert.equal(
    searchSuggestions(unfinished, ["Natural history"])[0].text,
    'deck:"Natural history"',
  );
});

test("filter names, states, properties and values complete in stages", () => {
  const keys = target("fern -de");
  assert.equal(completeTerm("fern -de", keys, searchSuggestions(keys)[0]), "-deck:");
  const state = target("is:du");
  assert.equal(completeTerm("is:du", state, searchSuggestions(state)[0]), "is:due ");
  assert.equal(searchSuggestions(target("prop:rep"))[0].text, "prop:reps=");
  assert.deepEqual(searchSuggestions(target("unrelated")), []);
  assert.equal(
    searchSuggestions(
      target("tag:"),
      Array.from({ length: 1000 }, (_, i) => String(i)),
    ).length,
    30,
  );
});
