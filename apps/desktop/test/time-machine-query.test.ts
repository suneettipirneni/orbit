import assert from "node:assert/strict";
import test from "node:test";
import { parseChangeQuery } from "../../web/src/components/time-machine/change-query.ts";
import {
  buildQuery,
  group,
  rule,
} from "../../web/src/components/card-browser/filters/expression.ts";

test("change chips preserve browser syntax and quoted, nested historical conditions", () => {
  const cards = '("deck:Renal physiology" OR is:new) -tag:exam';
  assert.deepEqual(parseChangeQuery(cards), { query: cards });
  assert.equal(parseChangeQuery("old text"), undefined);
  assert.deepEqual(parseChangeQuery('tag:renal (source:Editor OR -before:"A OR B") steps:>2'), {
    join: "all",
    items: [
      {
        join: "any",
        items: [
          { field: "origin", op: "is", value: "Editor" },
          { not: { field: "before", op: "is", value: "A OR B" } },
        ],
      },
      { field: "steps", op: "gt", value: "2" },
      { query: "tag:renal" },
    ],
  });
  const query = buildQuery(
    "",
    group([{ ...rule("after"), op: "contains", value: 'a "word" * (z)' }, rule("change")]),
  );
  assert.deepEqual(parseChangeQuery(query), {
    join: "all",
    items: [
      { field: "after", op: "contains", value: 'a "word" * (z)' },
      { field: "kind", op: "is", value: "Unsuspended" },
    ],
  });
  for (const invalid of ["before:", "source:Editor OR", "(steps:>1", 'after:"not closed'])
    assert.throws(() => parseChangeQuery(invalid));
});
