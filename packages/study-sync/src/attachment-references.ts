// The reviewer and the field editor must agree about the attachment
// named by the card. The editor additionally needs offsets into the
// original source. Only request those when a field can actually change.
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

export function localFile(name: string) {
  return name && name !== "." && name !== ".." && !/[/:\\\0]/.test(name);
}

// A slash inside a query is harmless. An encoded slash inside the path
// still disqualifies the filename. Sound tags bypass URL decoding.
export function* attachmentReferences(html: string, locate = false) {
  if (!/\[sound:|<(?:img|audio|video|source|object)\b/i.test(html)) return;
  const root = parseFragment(html, { sourceCodeLocationInfo: locate });
  // Walk in document order without recursing through deeply nested cards.
  const stack: DefaultTreeAdapterTypes.ChildNode[] = root.childNodes.slice().reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if (node.nodeName === "#text" && "value" in node) {
      const loc = node.sourceCodeLocation;
      // Decoded text can have a different length from its HTML source.
      // Preserve source offsets when the editor will splice in a new name.
      const text = loc ? html.slice(loc.startOffset, loc.endOffset) : node.value;
      for (const match of text.matchAll(/\[sound:([^\]\r\n]+)\]/gi)) {
        const name = loc ? match[1].replaceAll("&amp;", "&") : match[1];
        if (localFile(name))
          yield {
            name,
            raw: name,
            sound: loc && { start: loc.startOffset + match.index + 7, length: match[1].length },
          };
      }
    }
    if (!("tagName" in node)) continue;
    if (["script", "style", "textarea", "title", "template"].includes(node.tagName)) continue;
    for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]);
    if (!["img", "audio", "video", "source", "object"].includes(node.tagName)) continue;
    const key = node.tagName === "object" ? "data" : "src";
    const value = node.attrs.find((attr) => attr.name === key)?.value;
    if (!value) continue;
    const raw = value.split(/[?#]/, 1)[0];
    let name = raw;
    try {
      name = decodeURIComponent(raw);
    } catch {
      // A literal percent sign is legal in a filename.
    }
    if (localFile(name)) yield { name, raw, attr: node.sourceCodeLocation?.attrs?.[key] };
  }
}
