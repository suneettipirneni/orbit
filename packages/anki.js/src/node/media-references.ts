import { decodeEntities } from "./template/html.ts";

// Template expressions may contain colons ({{text:Back}}). Capture the
// raw attribute before applying the stricter rules for resolved paths.
export function* mediaAttributes(field: string) {
  const tags = /<(?:img|audio|video|object|source)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gis;
  for (const tag of field.matchAll(tags)) {
    const match = /\b(?:src|data)=(?:"([^"]+)"|'([^']+)'|([^ >]+))/i.exec(tag[0]);
    if (match) yield { name: match[1] ?? match[2] ?? match[3], offset: tag.index! + match.index };
  }
}

export function* fieldMediaReferences(field: string) {
  for (const { name: value } of mediaAttributes(field)) {
    // Split before decoding so an encoded # belongs to the filename.
    // A [sound:...] tag below is a literal filename, never a URL.
    const path = decodeEntities(value).split(/[?#]/, 1)[0];
    let name = path;
    try {
      name = decodeURIComponent(path);
    } catch {
      // Anki also permits literal percent signs in filenames.
    }
    if (name && !name.startsWith(".") && !/[/\\:\0]/.test(name)) yield name;
  }
  for (const [, name] of field.matchAll(/\[sound:(.+?)\]/gs)) yield decodeEntities(name);
}

export function* stylesheetReferences(text: string) {
  const css =
    /@import\s+(?:"(_[^"]*\.css)"|'(_[^']*\.css)')|url\(\s*(?:"(_[^"]+)"|'(_[^']+)'|(_.+?))\s*\)/gi;
  for (const [, ...groups] of text.matchAll(css)) yield groups.find(Boolean)!;
}

// Work backwards from a filename, touching only the attribute next to it.
// Scanning from the beginning for each URL makes large templates quadratic.
function isUrlAttribute(side: string, start: number) {
  if (side[start - 1] === '"' || side[start - 1] === "'") start--;
  const prefix = side.slice(0, start).trimEnd();
  if (!prefix.endsWith("=")) return false;
  const key = prefix.slice(0, -1).trimEnd();
  return /(?:^|\s)(?:src|data)$/i.test(key.slice(-6));
}

export function* staticMediaReferences(model: {
  css: string;
  templates: { front: string; back: string }[];
}) {
  yield* stylesheetReferences(model.css);
  for (const template of model.templates) {
    for (const side of [template.front, template.back]) {
      const assets = /\[sound:(_[^\]]+)\]|"(_[^"]+)"|'(_[^']+)'|\b(?:src|data)=(_[^ >]+)/g;
      for (const match of side.matchAll(assets)) {
        const name = match.slice(1).find(Boolean)!;
        // Only URL attributes carry a query or fragment. A sound tag can
        // name a file containing '#', and {{#Back}} starts a conditional.
        // The paired importer replaces exactly this same path slice.
        if (!name.includes("{{") && /[?#]/.test(name)) {
          const start = match.index + match[0].indexOf(name);
          if (isUrlAttribute(side, start)) {
            yield name.split(/[?#]/, 1)[0];
            continue;
          }
        }
        yield name;
      }
    }
  }
}

export function modelMediaReferences(model: {
  css?: string;
  tmpls: { qfmt: string; afmt: string; bqfmt?: string; bafmt?: string }[];
}) {
  return staticMediaReferences({
    css: model.css ?? "",
    // A browser preview can use a smaller picture than the actual card.
    // Include both formats in package exports and in the media usage index.
    templates: model.tmpls.flatMap(({ qfmt, afmt, bqfmt, bafmt }) => [
      { front: qfmt, back: afmt },
      { front: bqfmt ?? "", back: bafmt ?? "" },
    ]),
  });
}
