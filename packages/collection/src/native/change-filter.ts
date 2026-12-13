import type { CoreCollection } from "@orbit/anki-core";
import type { CardChange, ChangeFilter } from "@orbit/contracts";
import { findIds } from "./browser/search.ts";

type Match = (row: CardChange, label: string, steps: number, id?: number) => boolean;

// Compile once per comparison, before counting or paging. Card predicates use
// current Anki search results. Recorded values also work for unavailable cards.
export function changeFilter(core: CoreCollection, tree: ChangeFilter): Match {
  let nodes = 0;
  function invalid(): never {
    throw Error("Invalid change filter.");
  }
  function compile(node: ChangeFilter, depth: number): Match {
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
      const ids = new Set(findIds(core, { mode: "cards", scope: "all", query: node.query }));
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
