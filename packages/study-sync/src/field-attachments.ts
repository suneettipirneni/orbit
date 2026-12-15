// Mobile edits the literal source. Serializing a DOM after changing one
// src can change unrelated quotes, spacing, entities and cloze markup.
// Instead ask the HTML parser for offsets into the original string.
//
//   <img src='a%20b.png#x' alt='a b.png'> [sound:a b.png]
//             ^^^^^^^^^                         ^^^^^^^
//         URL decoding applies here         literal filename
//
// Only replace the indicated ranges. A file can appear multiple times
// and the same text can be meaningful elsewhere in the field.
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

interface Span {
  start: number;
  end: number;
}

function local(name: string) {
  return name && name !== "." && name !== ".." && !/[/:\\\0]/.test(name);
}

// A literal "#" begins a URL fragment. In "night&#32;sky.png" it
// belongs to the space entity instead. Walk the encoded source so a
// replacement preserves the exact original query and fragment spelling.
function pathLength(source: string) {
  const delimiters = /&#(?:x([0-9a-f]+)|(\d+));?|&(?:num|quest);|[?#]/gi;
  for (const match of source.matchAll(delimiters)) {
    const [, hex, decimal] = match;
    if (!hex && !decimal) return match.index;
    const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
    if (code === 35 || code === 63) return match.index;
  }
  return source.length;
}

function locations(html: string) {
  const found = new Map<string, Span[]>();
  function add(name: string, start: number, length: number) {
    if (!local(name)) return;
    const uses = found.get(name) ?? [];
    uses.push({ start, end: start + length });
    found.set(name, uses);
  }
  const root = parseFragment(html, { sourceCodeLocationInfo: true });
  const nodes: DefaultTreeAdapterTypes.ChildNode[] = [...root.childNodes];
  for (const node of nodes) {
    const loc = node.sourceCodeLocation;
    if ("tagName" in node) {
      if (["script", "style", "textarea", "title", "template"].includes(node.tagName)) continue;
      for (const child of node.childNodes) nodes.push(child);
      if (!["img", "audio", "video", "source", "object"].includes(node.tagName)) continue;
      const key = node.tagName === "object" ? "data" : "src";
      const attr = node.sourceCodeLocation?.attrs?.[key];
      const value = node.attrs.find((a) => a.name === key)?.value;
      if (!attr || !value) continue;
      const raw = html.slice(attr.startOffset, attr.endOffset);
      const prefix = /^[^=]+=\s*["']?/.exec(raw)?.[0];
      if (!prefix) continue;
      const literal = raw.slice(prefix.length).replace(/["']$/, "");
      let name = value.split(/[?#]/, 1)[0];
      try {
        name = decodeURIComponent(name);
      } catch {
        // A literal percent sign is legal in a filename.
      }
      add(name, attr.startOffset + prefix.length, pathLength(literal));
    } else if (loc && node.nodeName === "#text") {
      const source = html.slice(loc.startOffset, loc.endOffset);
      for (const match of source.matchAll(/\[sound:([^\]\r\n]+)\]/gi)) {
        add(match[1].replaceAll("&amp;", "&"), loc.startOffset + match.index + 7, match[1].length);
      }
    }
  }
  return found;
}

export function fieldFiles(html: string) {
  return [...locations(html).keys()];
}

export function relinkField(html: string, original: string, copy: string) {
  // The native writer returns a simple content name. Refuse anything
  // that would need quoting or could change the structure of the field.
  if (!/^[a-z0-9-]+\.[a-z0-9]{1,10}$/.test(copy)) throw Error("Invalid recovered filename.");
  const matches = locations(html).get(original);
  if (!matches) throw Error("This field no longer uses the attachment.");
  let result = "";
  let cursor = 0;
  for (const { start, end } of matches.sort((a, b) => a.start - b.start)) {
    if (start < cursor) throw Error("Ambiguous attachment reference.");
    result += html.slice(cursor, start) + copy;
    cursor = end;
  }
  return result + html.slice(cursor);
}
