import { enabled, references, type Condition } from "./template-sections.ts";
import { TemplateSyntaxError } from "../template/diagnostics.ts";
import { decodeEntities, stripTags } from "../template/html.ts";
import { parseTemplate } from "../template/parser.ts";

interface Source {
  /** Note fields in schema order. */
  flds: { name: string }[];
  /** Card templates in note type order. */
  tmpls: { qfmt: string; afmt: string; bqfmt?: string; bafmt?: string }[];
}

type Filename = (fields: string[]) => string;

// Compile once per note type. Keep the grammar in step with the paired
// importer's dynamic_media.rs. Only plain fields and text: are predictable
// without executing add-on code. Malformed templates still export intact.
function compile(name: string, ordinals: Map<string, number>): Filename | undefined {
  if (!/^_[a-zA-Z0-9_.-]+{{/.test(name) || !/\.[a-z0-9]+$/i.test(name) || /\.css$/i.test(name))
    return;
  let tokens;
  try {
    tokens = parseTemplate(name);
  } catch (error) {
    if (error instanceof TemplateSyntaxError) return;
    throw error;
  }

  type Part = string | { ordinal: number; text: boolean } | Condition | null;
  const parts: Part[] = [];
  for (const token of tokens) {
    if (token.kind === "literal") {
      if (!/^[a-zA-Z0-9_.-]+$/.test(token.text)) return;
      parts.push(token.text);
      continue;
    }
    if (token.kind === "end") {
      parts.push(null);
      continue;
    }
    if (!token.name || /[{}#^/]/.test(token.name)) return;
    const ordinal = ordinals.get(token.name);
    if (ordinal === undefined) return;
    if (token.kind === "section") {
      parts.push({ ordinal, negative: token.negative });
      continue;
    }
    if (token.filters.length && (token.filters.length > 1 || token.filters[0] !== "text")) return;
    parts.push({ ordinal, text: token.filters.length === 1 });
  }

  // Evaluate every part against ONE selected row. Combining independent
  // sets of values could silently include another deck's private picture.
  //
  //   Country   City         _map-{{Country}}-{{City}}.png
  //   US        Portland  -> _map-US-Portland.png
  //   CA        Ottawa    -> _map-CA-Ottawa.png
  //                          _map-CA-Portland.png stays on this device
  return (fields) => {
    let filename = "";
    // The parser already balanced the sections. A false outer section
    // stays hidden until its own closing token, even across nested ends.
    let hidden = 0;
    for (const part of parts) {
      if (part === null) {
        if (hidden) hidden--;
        continue;
      }
      if (typeof part !== "string" && "negative" in part) {
        if (hidden || !enabled(part, fields)) hidden++;
        continue;
      }
      if (hidden) continue;
      if (typeof part === "string") {
        filename += part;
      } else {
        const value = fields[part.ordinal] ?? "";
        filename += decodeEntities(part.text ? stripTags(value) : value);
      }
      // Stop a repeated field from multiplying a long answer into a
      // huge path. The caller also checks the final UTF-8 byte length.
      if (filename.length > 255) return "";
    }
    return filename;
  };
}

export function templateFiles(model: Source) {
  const files = new Map<string, Filename>();
  const uses = new Map<string, Condition[][]>();
  const ordinals = new Map(model.flds.map((field, index) => [field.name, index]));
  for (const template of model.tmpls) {
    for (const side of [template.qfmt, template.afmt, template.bqfmt, template.bafmt]) {
      if (!side?.includes("{{")) continue;
      for (const { name, conditions } of references(side, ordinals)) {
        const previous = uses.get(name);
        if (previous) {
          previous.push(conditions);
          continue;
        }
        const resolve = compile(name, ordinals);
        if (!resolve) continue;
        // Conditions on a single use must all hold. Across different
        // uses (question, answer, browser), one visible use is enough.
        const alternatives = [conditions];
        uses.set(name, alternatives);
        files.set(name, (fields) =>
          alternatives.some((branch) => branch.every((condition) => enabled(condition, fields)))
            ? resolve(fields)
            : "",
        );
      }
    }
  }
  return files;
}
