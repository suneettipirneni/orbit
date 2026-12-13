import type { CardScope } from "@orbit/contracts";
export const fields = {
  state: "Card state",
  mark: "Note mark",
  deck: "Deck",
  tag: "Tag",
  note: "Note type",
  card: "Card type",
  flag: "Flag",
  ivl: "Interval (days)",
  reps: "Reviews",
  lapses: "Lapses",
  added: "Added in last (days)",
  rated: "Answer history",
  introduced: "First studied (days)",
  edited: "Note edited (days)",
} as const;
export const changeFields = {
  change: "Change type",
  property: "Changed property",
  before: "Before",
  after: "After",
  source: "Source",
  steps: "Event count",
} as const;
export type Field = keyof typeof fields | keyof typeof changeFields;
export type Rule = {
  id: string;
  type: "rule";
  field: Field;
  op: string;
  value: string;
  rating?: string;
};
export type Group = { id: string; type: "group"; join: "all" | "any"; items: (Rule | Group)[] };
export const choices: Partial<Record<Field, string[]>> = {
  change: [
    "Unsuspended",
    "Suspended",
    "Flag",
    "Fields",
    "Tags",
    "Added",
    "Deleted",
    "Deck",
    "Decks",
    "Study sets",
    "Schedule",
    "Reviews",
    "Lapses",
    "Note type",
    "Buried",
    "Unburied",
  ],
  source: ["Browser", "Editor", "Study", "Study set", "Undo", "Redo"],
  mark: ["marked"],
  state: ["new", "due", "review", "learn", "suspended", "buried"],
  flag: ["0", "1", "2", "3", "4", "5", "6", "7"],
};
export const dayWindow = (field: Field) => ["added", "introduced", "edited"].includes(field);
export const numeric = (field: Field) =>
  dayWindow(field) || ["ivl", "reps", "lapses", "steps"].includes(field);
export function rule(field: Field = "state"): Rule {
  return {
    type: "rule",
    id: crypto.randomUUID(),
    field,
    op: "is",
    value: field === "rated" ? "7" : (choices[field]?.[0] ?? ""),
  };
}
export function group(items: Group["items"] = [rule()]): Group {
  return { id: crypto.randomUUID(), type: "group", join: "all", items };
}
export function scopeRule(scope: Exclude<CardScope, "all">): Rule {
  return { ...rule(scope === "marked" ? "mark" : "state"), value: scope };
}
export function scopedSearch(query: string, scope: CardScope) {
  const base = query.trim();
  return scope === "all" ? base : combineQuery(base, expression(scopeRule(scope)));
}
export function operators(field: Field) {
  if (field === "rated")
    return [
      ["is", "In last"],
      ["not", "Not in last"],
      ["on", "Exactly"],
    ];
  if (dayWindow(field))
    return [
      ["is", "Within"],
      ["not", "Outside"],
    ];
  if (numeric(field))
    return [
      ["is", "Equals"],
      ["gt", "Greater than"],
      ["lt", "Less than"],
      ["not", "Does not equal"],
    ];
  if (choices[field])
    return [
      ["is", "Is"],
      ["not", "Is not"],
    ];
  return [
    ["is", "Is"],
    ["not", "Is not"],
    ["contains", "Contains"],
  ];
}
function expression(item: Rule | Group): string {
  if (item.type === "group") {
    const parts = item.items.map(expression).filter(Boolean);
    return parts.length > 1
      ? "(" + parts.join(item.join === "any" ? " OR " : " ") + ")"
      : (parts[0] ?? "");
  }
  const { field, op } = item;
  const value = item.value.trim();
  if (!value) return "";
  const prefix = op === "not" ? "-" : "";
  if (field === "steps")
    return prefix + "steps:" + (op === "gt" ? ">" : op === "lt" ? "<" : "") + value;
  if (field === "rated") {
    const when = op === "on" ? "prop:rated=" + -Number(value) : "rated:" + value;
    return prefix + when + (item.rating ? ":" + item.rating : "");
  }
  if (dayWindow(field)) return prefix + field + ":" + value;
  if (numeric(field))
    return prefix + "prop:" + field + (op === "gt" ? ">" : op === "lt" ? "<" : "=") + value;
  if (field === "state") return prefix + "is:" + value;
  if (field === "mark") return prefix + "tag:re:^marked$";
  if (field === "flag") return prefix + "flag:" + value;
  const escaped = escapeFilterValue(value);
  return prefix + '"' + field + ":" + (op === "contains" ? "*" + escaped + "*" : escaped) + '"';
}
export function escapeFilterValue(value: string) {
  return Array.from(value, (char) =>
    ['"', String.fromCharCode(92), "*", "_"].includes(char) ? String.fromCharCode(92) + char : char,
  ).join("");
}
export function buildQuery(base: string, tree: Group) {
  return combineQuery(base, expression(tree));
}
function combineQuery(base: string, conditions: string) {
  return !conditions ? base : !base ? conditions : "(" + base + ") " + conditions;
}
export function countRules(tree: Group): number {
  return tree.items.reduce((n, item) => n + (item.type === "rule" ? 1 : countRules(item)), 0);
}
