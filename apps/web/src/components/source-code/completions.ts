import type { EditorState } from "@tiptap/pm/state";
import type { SourceKind } from "./document";

const tags =
  "a abbr article aside audio b blockquote br button caption code dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img input kbd label li main mark ol p pre ruby rt section small source span strong style sub summary sup table tbody td th thead tr u ul video".split(
    " ",
  );
const attributes =
  "alt aria-label class controls dir height href id lang src style title width".split(" ");
const special = ["Tags", "Type", "Deck", "Subdeck", "Card", "CardFlag"];

export function completions(
  state: EditorState,
  kind: SourceKind,
  fields: string[],
  explicit = false,
) {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock) return;
  const before = $from.parent.textBetween(0, $from.parentOffset, "", "\uFFFC");
  let values: string[];
  let match: RegExpExecArray | null;
  let prefix = "";
  let suffix = "";
  if (kind === "javascript") {
    const match = /[\w.]*$/u.exec(before)!;
    if (!match[0] && !explicit) return;
    return result(
      $from.pos - match[0].length,
      $from.pos,
      match[0],
      [
        "states.current",
        "states.again",
        "states.hard",
        "states.good",
        "states.easy",
        "customData.again",
        "customData.hard",
        "customData.good",
        "customData.easy",
        "ctx.deckName",
        "ctx.seed",
        "Math.random()",
        "Math.round()",
        "Math.min()",
        "Math.max()",
      ],
      "",
      "",
    );
  }
  if (kind === "template" && (match = /\{\{([#^/]?)([^{}\n]*)$/u.exec(before))) {
    prefix = "{{" + match[1];
    suffix = "}}";
    const filter = match[2].lastIndexOf(":");
    if (filter !== -1) prefix += match[2].slice(0, filter + 1);
    values = [
      ...new Set([
        ...fields,
        ...special,
        ...(match[1] || filter >= 0
          ? []
          : ["FrontSide", ...fields.flatMap((f) => ["cloze:" + f, "text:" + f, "type:" + f])]),
      ]),
    ];
  } else if (kind === "css" && (match = /(?:^|[;{])\s*([a-z-]*)$/iu.exec(before))) {
    if (!match[1] && !explicit) return;
    values = Object.keys(document.documentElement.style)
      .filter((p) => /^[a-z][A-Za-z]+$/.test(p))
      .map((p) => p.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()));
    values.push(
      "color",
      "background-color",
      "font-family",
      "font-size",
      "display",
      "padding",
      "margin",
      "text-align",
      "border",
    );
    return result(
      $from.pos - match[1].length,
      $from.pos,
      match[1],
      [...new Set(values)].sort(),
      "",
      ": ",
    );
  } else if (kind !== "css" && (match = /<\/?([\w-]*)$/u.exec(before))) {
    return result($from.pos - match[1].length, $from.pos, match[1], tags, "", ">");
  } else if (kind !== "css" && (match = /<[\w-]+\s+[^<>]*?\b([\w-]+)$/u.exec(before))) {
    return result($from.pos - match[1].length, $from.pos, match[1], attributes, "", '=""');
  } else if (explicit && kind === "template") {
    return result($from.pos, $from.pos, "", fields, "{{", "}}");
  } else return;
  return result(
    $from.pos - match[0].length,
    $from.pos,
    match[0].slice(prefix.length),
    values,
    prefix,
    suffix,
  );
}

function result(
  from: number,
  to: number,
  query: string,
  values: string[],
  prefix: string,
  suffix: string,
) {
  const options = values
    .filter((v) => v.toLowerCase().startsWith(query.toLowerCase()))
    .slice(0, 8)
    .map((label) => ({ label, insert: prefix + label + suffix }));
  if (options.length) return { from, to, options };
}
