import { mediaAttributes } from "../media-references.ts";
import { TemplateSyntaxError } from "../template/diagnostics.ts";
import { decodeEntities, stripTags } from "../template/html.ts";
import { parseTemplate } from "../template/parser.ts";

interface Source {
  flds: { name: string }[];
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

  const parts: (string | { ordinal: number; text: boolean })[] = [];
  for (const token of tokens) {
    if (token.kind === "literal") {
      if (!/^[a-zA-Z0-9_.-]+$/.test(token.text)) return;
      parts.push(token.text);
      continue;
    }
    if (token.kind !== "field" || !token.name || /[{}#^/]/.test(token.name)) return;
    if (token.filters.length && (token.filters.length > 1 || token.filters[0] !== "text")) return;
    const ordinal = ordinals.get(token.name);
    if (ordinal === undefined) return;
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
    for (const part of parts) {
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
  const ordinals = new Map(model.flds.map((field, index) => [field.name, index]));
  for (const template of model.tmpls) {
    for (const side of [template.qfmt, template.afmt, template.bqfmt, template.bafmt]) {
      if (!side?.includes("{{")) continue;
      const audio = Array.from(side.matchAll(/\[sound:([^\]]+)\]/g), (match) => match[1]);
      for (const name of [...mediaAttributes(side), ...audio]) {
        const resolve = compile(name, ordinals);
        if (resolve) files.set(name, resolve);
      }
    }
  }
  return files;
}
