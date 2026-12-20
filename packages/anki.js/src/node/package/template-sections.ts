import { mediaAttributes } from "../media-references.ts";
import { TemplateSyntaxError } from "../template/diagnostics.ts";
import { fieldIsEmpty } from "../template/html.ts";
import { parseTemplate } from "../template/parser.ts";

export type Condition = { ordinal: number; negative: boolean };

export function enabled(condition: Condition, fields: string[]) {
  return fieldIsEmpty(fields[condition.ordinal] ?? "") === condition.negative;
}

// Anki allows a section around a whole tag as well as inside a path.
//
//   {{#City}} <img src="_map-{{Country}}.jpg"> {{/City}}
//   ^ section    ^ reference                     ^ end
//
// Walk the two streams in source order. Snapshot the surrounding
// conditions at the start of each reference. Sections inside its name
// are evaluated separately by the filename compiler.
export function* references(side: string, ordinals: Map<string, number>) {
  const audio = Array.from(side.matchAll(/\[sound:([^\]]+)\]/g), (match) => ({
    name: match[1],
    offset: match.index!,
  }));
  const paths = [...mediaAttributes(side), ...audio].sort((a, b) => a.offset - b.offset);
  if (!paths.length) return;

  let tokens;
  try {
    tokens = parseTemplate(side);
  } catch (error) {
    if (error instanceof TemplateSyntaxError) return;
    throw error;
  }
  const stack: (Condition | undefined)[] = [];
  let next = 0;
  for (const path of paths) {
    while (next < tokens.length) {
      const token = tokens[next];
      if (token.kind === "section" || token.kind === "end") {
        if (token.offset >= path.offset) break;
        if (token.kind === "end") stack.pop();
        else {
          // Card-specific variables (e.g. c1) cannot be inferred from
          // note fields. Preserve possible uses on any sibling card.
          const ordinal = ordinals.get(token.name);
          stack.push(ordinal === undefined ? undefined : { ordinal, negative: token.negative });
        }
      }
      next++;
    }
    yield { name: path.name, conditions: stack.filter((c): c is Condition => !!c) };
  }
}
