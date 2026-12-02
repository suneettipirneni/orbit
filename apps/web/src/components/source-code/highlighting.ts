import { parser as javascript } from "@lezer/javascript";
import { parser as css } from "@lezer/css";
import { parser as html } from "@lezer/html";
import { classHighlighter, highlightTree } from "@lezer/highlight";
import { Plugin } from "@tiptap/pm/state";
import type { Node } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { sourceText, type SourceKind } from "./document";

function highlight(doc: Node, kind: SourceKind) {
  const segments: { start: number; end: number; pos: number }[] = [];
  let offset = 0;
  doc.forEach((line, linePos) => {
    line.forEach((node, pos) => {
      const length = node.isText ? node.nodeSize : node.attrs.raw.length;
      if (node.isText)
        segments.push({ start: offset, end: offset + length, pos: linePos + 1 + pos });
      offset += length;
    });
    offset++;
  });
  const decorations: Decoration[] = [];
  let first = 0;
  highlightTree(
    (kind === "javascript" ? javascript : kind === "css" ? css : html).parse(sourceText(doc)),
    classHighlighter,
    (from, to, style) => {
      while (first < segments.length && segments[first].end <= from) first++;
      for (let i = first; i < segments.length && segments[i].start < to; i++) {
        const s = segments[i];
        decorations.push(
          Decoration.inline(
            s.pos + Math.max(0, from - s.start),
            s.pos + Math.min(to, s.end) - s.start,
            { class: style },
          ),
        );
      }
    },
  );
  return DecorationSet.create(doc, decorations);
}

export function highlighting(kind: SourceKind) {
  return new Plugin<DecorationSet>({
    state: {
      init: (_, state) => highlight(state.doc, kind),
      apply: (tr, prev) => (tr.docChanged ? highlight(tr.doc, kind) : prev),
    },
    props: {
      decorations(state) {
        return this.getState(state);
      },
    },
  });
}
