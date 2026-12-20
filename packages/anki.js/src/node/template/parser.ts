import { TemplateSyntaxError } from "./diagnostics.ts";

type Token =
  | { kind: "literal"; text: string }
  | { kind: "field"; name: string; filters: string[]; reference: string }
  | { kind: "section"; name: string; negative: boolean; offset: number }
  | { kind: "end"; offset: number };

const alternate = "{{=<% %>=}}";
// A batch export usually visits a small set of templates repeatedly. Cache
// only compiled templates, independent of the note and its field contents.
const compiled = new Map<string, Token[]>();

function parse(source: string): Token[] {
  const length = source.length;
  const trimmed = source.replace(/^\p{White_Space}+/u, "");
  const oldStyle = trimmed.startsWith(alternate);
  if (oldStyle) {
    source = trimmed;
    while (source.startsWith(alternate)) source = source.slice(alternate.length);
  }
  const starts = oldStyle ? /<%|<!--/g : /{{|<!--/g;
  const closes = oldStyle ? "%>" : "}}";
  const result: Token[] = [];
  const sections: string[] = [];
  let pos = 0;
  let exhaustedHandles = false;
  let exhaustedComments = false;
  for (let opening = starts.exec(source); opening; opening = starts.exec(source)) {
    const comment = opening[0] === "<!--";
    if (comment ? exhaustedComments : exhaustedHandles) continue;
    const after = starts.lastIndex;
    const closing = comment ? "-->" : closes;
    const end = source.indexOf(closing, after);
    if (end < 0) {
      if (comment) exhaustedComments = true;
      else exhaustedHandles = true;
      continue;
    }
    starts.lastIndex = end + closing.length;
    // Preserve HTML comments verbatim, including any handles inside them.
    if (comment) continue;
    if (opening.index > pos)
      result.push({ kind: "literal", text: source.slice(pos, opening.index) });
    pos = starts.lastIndex;
    const tag = source
      .slice(after, end)
      .replace(/^{+/, "")
      .replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
    const lead = tag[0];
    if (tag.length > 1 && (lead === "#" || lead === "^" || lead === "/")) {
      // Media extraction needs to know which sections enclose each
      // reference. Report positions in the original, untrimmed face.
      const offset = length - source.length + opening.index;
      const name = tag.slice(1).replace(/^\p{White_Space}+/u, "");
      if (lead === "/") {
        const expected = sections.pop();
        if (name !== expected) throw new TemplateSyntaxError({ kind: "not-open", name, expected });
        result.push({ kind: "end", offset });
      } else {
        sections.push(name);
        result.push({ kind: "section", name, negative: lead === "^", offset });
      }
    } else {
      const filters = tag.split(":");
      const name = filters.pop()!;
      result.push({ kind: "field", name, filters, reference: tag });
    }
  }
  if (sections.length)
    throw new TemplateSyntaxError({ kind: "not-closed", name: sections.at(-1)! });
  if (pos < source.length) result.push({ kind: "literal", text: source.slice(pos) });
  return result;
}

export function parseTemplate(source: string): readonly Token[] {
  const existing = compiled.get(source);
  if (existing) return existing;
  const tokens = parse(source);
  if (source.length <= 64 * 1024) {
    if (compiled.size === 32) compiled.delete(compiled.keys().next().value!);
    compiled.set(source, tokens);
  }
  return tokens;
}
