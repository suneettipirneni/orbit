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
export function escapeFilterValue(value: string) {
  return Array.from(value, (char) =>
    ['"', String.fromCharCode(92), "*", "_"].includes(char) ? String.fromCharCode(92) + char : char,
  ).join("");
}

export type CollectionField = "deck" | "tag" | "note" | "card";
export const filters: Record<string, string> = {
  deck: fields.deck,
  tag: fields.tag,
  is: fields.state,
  note: fields.note,
  card: fields.card,
  flag: fields.flag,
  preset: "Deck preset",
  added: fields.added,
  rated: fields.rated,
  edited: fields.edited,
  introduced: fields.introduced,
  prop: "Card property",
  resched: "Rescheduled in last (days)",
  cid: "Card ID",
  nid: "Note ID",
  did: "Deck ID",
  mid: "Note type ID",
  re: "Regular expression",
  w: "Whole word",
  nc: "Ignore accents",
  sc: "Ignore cloze markup",
  "has-cd": "Custom data",
  dupe: "Duplicate notes",
};

export function tokenTone(key: string) {
  switch (key) {
    case "deck":
    case "did":
      return "deck";
    case "tag":
      return "tag";
    case "note":
    case "card":
    case "mid":
      return "type";
    case "is":
    case "flag":
      return "state";
    default:
      return "other";
  }
}

export interface SearchTerm {
  /** Start offset in the original query. */
  start: number;
  /** End offset in the original query. */
  end: number;
  /** Search operator preceding the value. */
  key: string;
  /** Offset where the search term's value begins. */
  valueStart: number;
  /** Whether the search term has a closing delimiter. */
  closed: boolean;
}

// Keep offsets in the input's UTF-16 coordinates. Both deck:"A B" and "deck:A B"
// are valid, and an unfinished quote must remain one term during editing.
export function searchTerms(query: string) {
  const terms: SearchTerm[] = [];
  for (let start = 0; start < query.length;) {
    if (query.startsWith("-(", start)) {
      start += 2;
      continue;
    }
    if (/[\s()]/.test(query[start])) {
      start++;
      continue;
    }
    let end = start;
    let quoted = false;
    let colon = -1;
    while (end < query.length) {
      const c = query[end];
      if (!quoted && /[\s()]/.test(c)) break;
      if (c === "\\" && end + 1 < query.length) end++;
      else if (c === '"') quoted = !quoted;
      else if (c === ":" && colon < 0) colon = end;
      end++;
    }
    const key = colon < 0 ? "" : query.slice(start, colon).replace(/^-?"?/, "").toLowerCase();
    terms.push({ start, end, key, closed: !quoted, valueStart: colon < 0 ? end : colon + 1 });
    start = end;
  }
  return terms;
}

export interface SearchPart {
  /** Individual condition in the search. */
  term: SearchTerm;
  /** Zero-based position in the containing list. */
  index: number;
  /** Opening parentheses for this part. */
  open: string;
  /** Closing parentheses for this part. */
  close: string;
  /** Logical operator connecting adjacent search terms. */
  join?: Conjunction;
}
export interface Conjunction {
  /** Human-readable text identifying this control. */
  label: "AND" | "OR";
  /** Start offset in the original query. */
  start: number;
  /** End offset in the original query. */
  end: number;
}

// Keep parentheses and conjunctions with their operands when wrapping. Anki's
// implicit AND is visual only, so copying a query preserves the original syntax.
export function searchParts(query: string, terms: SearchTerm[], editing?: "term" | "query") {
  const parts: SearchPart[] = [];
  let prefix = 0;
  let index = 0;
  let join: Conjunction | undefined;
  if (editing === "query") return { parts, prefix };
  for (const term of terms) {
    const { start, end, key, valueStart, closed } = term;
    const text = query.slice(start, end).toUpperCase();
    const operator = text === "AND" || text === "OR";
    const prev = parts.at(-1);
    const open = query.slice(prefix, start).replace(/\s/g, "");
    if (!join && prev && (prev.term.key || prev.close) && (key || open)) {
      join = { label: "AND", start: prefix, end: prefix };
    }
    if (!closed || (key && valueStart === end)) break;
    if (end === query.length && (editing === "term" || (!key && !operator))) break;
    if (operator) {
      if (join || open) break;
      join = { label: text, start, end };
      prefix = end;
    } else {
      const close = query.slice(end).match(/^(?:\s*\))*/)?.[0] ?? "";
      parts.push({ term, index, open, close: close.replace(/\s/g, ""), join });
      if (key) index++;
      join = undefined;
      prefix = end + close.length;
    }
    while (prefix < query.length && /\s/.test(query[prefix])) prefix++;
  }
  return { parts, prefix, join };
}

export function completionTarget(
  query: string,
  terms: SearchTerm[],
  caret: number,
  selectionEnd?: number,
) {
  const term = terms.find(({ start, end }) => start <= caret && caret <= end);
  const { start = caret, end = caret, key = "", valueStart = caret } = term ?? {};
  // A caret immediately before an existing term is an insertion point.
  if (term && start === caret) {
    if (!key || selectionEnd !== end) return undefined;
    return {
      start,
      end,
      key: "",
      valueStart: start,
      fragment: "",
      negative: query[start] === "-",
      collection: undefined,
    };
  }
  const negative = query[start] === "-";
  const fragment = query
    .slice(key ? valueStart : start + Number(negative), caret)
    .replace(/^"|"$/g, "")
    .replace(/\\(["\\*_])/g, "$1")
    .toLowerCase();
  const collection: CollectionField | undefined =
    key === "deck" || key === "note" || key === "tag" || key === "card" ? key : undefined;
  return { start, end, key, valueStart, fragment, negative, collection };
}

type Target = NonNullable<ReturnType<typeof completionTarget>>;
export interface Suggestion {
  /** Stable key used to match this entry across updates. */
  key: string;
  /** Human-readable text identifying this control. */
  label: string;
  /** Text displayed for this entry. */
  text: string;
  /** Whether all required work has finished. */
  complete: boolean;
}

const properties = {
  ivl: fields.ivl,
  reps: fields.reps,
  lapses: fields.lapses,
  due: "Due date",
  ease: "Ease",
  pos: "Position",
};

const days = ["1", "7", "30", "90"];
const daysFields = new Set(["added", "edited", "introduced", "rated", "resched"]);
const fixedValues = new Map<string, string[] | undefined>([
  ["is", choices.state],
  ["flag", choices.flag],
  ...Array.from(daysFields, (key) => [key, days] as const),
]);

export function searchSuggestions(
  { key, fragment, collection }: Target,
  names: string[] = [],
  changes = false,
): Suggestion[] {
  if (!key) {
    return Object.entries(changes ? { ...changeFields, ...filters } : filters)
      .filter(
        ([name, label]) => name.startsWith(fragment) || label.toLowerCase().startsWith(fragment),
      )
      .map(([name, label]) => ({ key: name, label, text: name + ":", complete: false }));
  }
  if (key === "prop") {
    return Object.entries(properties)
      .filter(([name]) => name.startsWith(fragment))
      .map(([name, label]) => ({ key, label, text: "prop:" + name + "=", complete: false }));
  }
  const values = collection
    ? names
    : changes && (key === "change" || key === "source")
      ? choices[key]
      : fixedValues.get(key);
  const suggestions: Suggestion[] = [];
  for (const label of values ?? []) {
    if (
      collection
        ? !label.toLowerCase().includes(fragment)
        : !label.toLowerCase().startsWith(fragment)
    )
      continue;
    const value = escapeFilterValue(label);
    const text = key + ":" + (/[\s()"]/.test(value) ? '"' + value + '"' : value);
    suggestions.push({ key, label, text, complete: true });
    if (suggestions.length === 30) break;
  }
  return suggestions;
}

export function completeTerm(query: string, target: Target, suggestion: Suggestion) {
  const { end, negative } = target;
  const replacement = (negative ? "-" : "") + suggestion.text;
  const space = suggestion.complete && end === query.length ? " " : "";
  return replacement + space;
}

// Expand the removed span through empty groups and one adjacent conjunction.
// Never rewrite the rest of the string (in particular quoted field values).
export function removeSearchTerm(query: string, term: SearchTerm) {
  let left = query.slice(0, term.start).trimEnd();
  let right = query.slice(term.end).trimStart();
  while (right.startsWith(")") && /(?:^|[^\\])(?:\\\\)*\($/.test(left)) {
    left = left.replace(/-?\($/, "").trimEnd();
    right = right.slice(1).trimStart();
  }
  if (/^(?:or|and)(?=\s|\()/i.test(right)) {
    right = right.replace(/^(?:or|and)\s*/i, "");
  } else {
    left = left.replace(/([\s)])(?:or|and)$/i, "$1").trimEnd();
  }
  const separate = left && right && !left.endsWith("(") && !right.startsWith(")");
  return left + (separate ? " " : "") + right;
}

const chipFields: Record<string, string> = {
  is: "State",
  note: "Note type",
  card: "Card type",
  added: "Added",
  edited: "Edited",
  resched: "Rescheduled",
  introduced: "Introduced",
  rated: "Rated",
  prop: "Property",
};

export function chipLabel(query: string, term: SearchTerm, changes = false) {
  const { key, start, valueStart, end } = term;
  const negative = query[start] === "-";
  const name = query.slice(start + Number(negative), valueStart - 1).replace(/^"/, "");
  const from = valueStart + Number(query[valueStart] === '"');
  const to = end - Number(from !== valueStart || query[start + Number(negative)] === '"');
  let value = query.slice(from, to).replace(/\\(["\\*_])/g, "$1");
  let field = Object.hasOwn(chipFields, key)
    ? chipFields[key]
    : Object.hasOwn(filters, key)
      ? filters[key]
      : name;
  let operator = "is";
  if (changes && Object.hasOwn(changeFields, key)) {
    field = changeFields[key as keyof typeof changeFields];
    if (key === "steps" && /^[<>=]/.test(value)) {
      operator = value[0];
      value = value.slice(1);
    } else if (
      value.length > 1 &&
      query[from] === "*" &&
      query[to - 1] === "*" &&
      query[to - 2] !== "\\"
    ) {
      operator = "contains";
      value = value.slice(1, -1);
    }
  } else if (key === "is") {
    value = value === "learn" ? "Learning" : value.charAt(0).toUpperCase() + value.slice(1);
  } else if (key === "tag" && value === "re:^marked$") {
    value = "Marked";
  } else if (daysFields.has(key) && /^\d+$/.test(value)) {
    operator = "within";
    value += value === "1" ? " day" : " days";
  } else if (key === "prop") {
    const match = /^(\w+)([=<>!]+)(.+)$/.exec(value);
    if (match) {
      const [, property, comparison, amount] = match;
      field = Object.hasOwn(properties, property)
        ? properties[property as keyof typeof properties]
        : property;
      operator = comparison;
      value = amount;
    }
  }
  return { field, operator, value, negative, from, to };
}
