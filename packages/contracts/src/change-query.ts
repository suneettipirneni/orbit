import type { ChangeFilter } from "./time-machine.ts";
import { changeFields, searchTerms, chipLabel, type SearchTerm } from "./search.ts";
// Leave browser-only expressions intact. For mixed queries the browser lexer
// already identifies quoted and escaped terms. Split only the boolean structure
// around historical operands, passing card-only subexpressions back to Anki.
function combine(join: "all" | "any", nodes: ChangeFilter[]): ChangeFilter {
  if (nodes.length === 1) return nodes[0];
  const items: ChangeFilter[] = [];
  const queries: string[] = [];
  for (const node of nodes) {
    if ("query" in node) queries.push(node.query);
    else items.push(node);
  }
  if (queries.length)
    items.push({
      query:
        queries.length === 1 ? queries[0] : "(" + queries.join(join === "all" ? " " : " OR ") + ")",
    });
  return items.length === 1 ? items[0] : { join, items };
}
function operand(query: string, term: SearchTerm): ChangeFilter {
  const key = term.key;
  if (!Object.hasOwn(changeFields, key)) return { query: query.slice(term.start, term.end) };
  const { operator, value, negative } = chipLabel(query, term, true);
  if (!term.closed || !value.trim()) throw Error("Enter a value for " + key + ".");
  const field = key === "change" ? "kind" : key === "source" ? "origin" : key;
  if (
    field !== "kind" &&
    field !== "origin" &&
    field !== "property" &&
    field !== "steps" &&
    field !== "before" &&
    field !== "after"
  )
    throw Error("Unknown change filter.");
  const op =
    operator === ">" ? "gt" : operator === "<" ? "lt" : operator === "contains" ? "contains" : "is";
  const filter = { field, op, value } satisfies ChangeFilter;
  return negative ? { not: filter } : filter;
}
export function parseChangeQuery(query: string): ChangeFilter | undefined {
  const terms = searchTerms(query);
  if (!terms.some((t) => t.key)) return undefined;
  if (!terms.some((t) => Object.hasOwn(changeFields, t.key))) return { query };
  const tokens: (string | SearchTerm)[] = [];
  let pos = 0;
  for (const term of terms) {
    tokens.push(...query.slice(pos, term.start).replace(/\s/g, ""));
    const text = query.slice(term.start, term.end).toUpperCase();
    tokens.push(text === "AND" || text === "OR" ? text : term);
    pos = term.end;
  }
  tokens.push(...query.slice(pos).replace(/\s/g, ""));
  let i = 0;
  function invalid(): never {
    throw Error("Check the parentheses and operators in your search.");
  }
  function group(depth: number): ChangeFilter {
    if (depth > 16) invalid();
    const alternatives: ChangeFilter[] = [];
    let conditions: ChangeFilter[] = [];
    while (i < tokens.length && tokens[i] !== ")") {
      if (conditions.length && (tokens[i] === "AND" || tokens[i] === "OR")) {
        if (tokens[i++] === "OR") {
          alternatives.push(combine("all", conditions));
          conditions = [];
        }
      }
      const negate = tokens[i] === "-";
      if (negate) i++;
      const term = tokens[i++];
      if (term === "(") {
        const child = group(depth + 1);
        if (tokens[i++] !== ")") invalid();
        conditions.push(negate ? { not: child } : child);
      } else if (typeof term === "object" && !negate) conditions.push(operand(query, term));
      else invalid();
    }
    if (!conditions.length) invalid();
    alternatives.push(combine("all", conditions));
    return combine("any", alternatives);
  }
  const result = group(0);
  if (i !== tokens.length) invalid();
  return result;
}

type ChangeMatch<Id> = (
  row: { field: string; before: string; after: string; origin: string },
  label: string,
  steps: number,
  id?: Id,
) => boolean;

// Both clients compare recorded values locally. Card expressions use the
// platform's Anki collection and match only cards that still exist.
export function compileChangeFilter<Id>(
  tree: ChangeFilter,
  matches: (query: string) => ReadonlySet<Id>,
): ChangeMatch<Id> {
  let nodes = 0;
  function invalid(): never {
    throw Error("Invalid change filter.");
  }
  function compile(node: ChangeFilter, depth: number): ChangeMatch<Id> {
    if (!node || typeof node !== "object" || ++nodes > 128 || depth > 16) invalid();
    if ("not" in node) {
      const child = compile(node.not, depth + 1);
      return (row, label, steps, id) => !child(row, label, steps, id);
    }
    if ("join" in node) {
      if (!Array.isArray(node.items) || !node.items.length || !["all", "any"].includes(node.join))
        invalid();
      const children = node.items.map((child) => compile(child, depth + 1));
      return (row, label, steps, id) =>
        node.join === "all"
          ? children.every((test) => test(row, label, steps, id))
          : children.some((test) => test(row, label, steps, id));
    }
    if ("query" in node) {
      if (typeof node.query !== "string" || !node.query.trim()) invalid();
      const ids = matches(node.query);
      return (_row, _label, _steps, id) => id !== undefined && ids.has(id);
    }
    const { field, op, value } = node;
    if (typeof value !== "string" || !value.trim()) invalid();
    if (field === "steps") {
      const n = Number(value);
      if (!Number.isSafeInteger(n) || n < 0 || !["is", "not", "gt", "lt"].includes(op)) invalid();
      return (_row, _label, steps) =>
        op === "gt"
          ? steps > n
          : op === "lt"
            ? steps < n
            : op === "not"
              ? steps !== n
              : steps === n;
    }
    if (
      !["before", "after", "origin", "property", "kind"].includes(field) ||
      !["is", "not", "contains"].includes(op)
    )
      invalid();
    const needle = value.trim().toLowerCase();
    return (row, label) => {
      const actual = (
        field === "kind"
          ? label
          : field === "property"
            ? row.field.replace(/^Field · /, "")
            : row[field]
      ).toLowerCase();
      return op === "contains"
        ? actual.includes(needle)
        : op === "not"
          ? actual !== needle
          : actual === needle;
    };
  }
  return compile(tree, 0);
}
