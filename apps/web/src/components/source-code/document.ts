import { Node, type JSONContent } from "@tiptap/core";
import type { Node as ModelNode } from "@tiptap/pm/model";

export type SourceKind = "field" | "template" | "css" | "javascript";

export function tokenFor(raw: string, kind: SourceKind) {
  if (kind === "css" || kind === "javascript" || !/^\{\{[^{}\n]+\}\}$/u.test(raw)) return;
  const inner = raw.slice(2, -2);
  const cloze = /^c(\d+(?:,\d+)*)::(.+?)(?:::.*)?$/iu.exec(inner);
  if (cloze) return { raw, label: cloze[2], prefix: "c" + cloze[1] };
  if (kind === "template") return { raw, label: inner, prefix: "" };
}

export function sourceDocument(value: string, kind: SourceKind): JSONContent {
  return {
    type: "doc",
    content: value.split("\n").map((line) => {
      const content: JSONContent[] = [];
      let start = 0;
      if (kind !== "css" && kind !== "javascript")
        for (const match of line.matchAll(/\{\{[^{}\n]+\}\}/gu)) {
          const attrs = tokenFor(match[0], kind);
          if (!attrs) continue;
          if (match.index > start)
            content.push({ type: "text", text: line.slice(start, match.index) });
          content.push({ type: "ankiToken", attrs });
          start = match.index + match[0].length;
        }
      if (start < line.length) content.push({ type: "text", text: line.slice(start) });
      return { type: "sourceLine", content };
    }),
  };
}

export const rawToken = (node: ModelNode) => String(node.attrs.raw);
export const sourceText = (doc: ModelNode) => doc.textBetween(0, doc.content.size, "\n", rawToken);

export const sourceNodes = [
  Node.create({ name: "doc", topNode: true, content: "sourceLine+" }),
  Node.create({
    name: "sourceLine",
    group: "block",
    content: "inline*",
    whitespace: "pre",
    parseHTML: () => [{ tag: "p" }],
    renderHTML: () => ["p", 0],
  }),
  Node.create({ name: "text", group: "inline" }),
  Node.create({
    name: "ankiToken",
    inline: true,
    group: "inline",
    atom: true,
    selectable: true,
    addAttributes: () => ({
      raw: { default: "" },
      label: { default: "" },
      prefix: { default: "" },
    }),
    renderText: ({ node }) => rawToken(node),
    renderHTML({ node }) {
      const { raw, prefix, label } = node.attrs;
      return [
        "span",
        { class: "anki-source-token", title: raw, "aria-label": raw },
        ...(prefix ? [["small", prefix]] : []),
        label,
      ];
    },
  }),
];
