import { type ClozeNode, deletions, parseClozes } from "./cloze-parser.ts";
import { encodeAttribute, stripTags } from "./html.ts";
import { renderMask } from "./occlusion-filter.ts";

function content(nodes: ClozeNode[]): string {
  return nodes.map((node) => (typeof node === "string" ? node : content(node.children))).join("");
}

export function clozeFilter(source: string, ordinal: number, question: boolean, only: boolean) {
  const nodes = parseClozes(source);
  const number = ordinal + 1;
  if (only) {
    const matches = [];
    for (const node of deletions(nodes)) {
      if (node.ordinals.includes(number))
        matches.push(question ? node.hint : content(node.children));
    }
    return matches.join(", ");
  }
  let found = false;
  function render(node: ClozeNode): string {
    if (typeof node === "string") return node;
    const active = node.ordinals.includes(number);
    if (active) found = true;
    const first = node.children[0];
    if (typeof first === "string" && first.startsWith("image-occlusion:")) {
      return renderMask(first.slice("image-occlusion:".length), node.ordinals, active, question);
    }
    const inner = node.children.map(render).join("");
    const numbers = node.ordinals.join(",");
    if (question && active)
      return `<span class="cloze" data-cloze="${encodeAttribute(inner)}" data-ordinal="${numbers}">[${node.hint}]</span>`;
    return `<span class="${active ? "cloze" : "cloze-inactive"}" data-ordinal="${numbers}">${inner}</span>`;
  }
  const rendered = nodes.map(render).join("");
  if (!found) return "";
  return rendered.replace(
    /(\\(?:\(|\[))(.*?)(\\(?:\)|\]))/gs,
    (_, open: string, inner: string, close: string) => open + stripTags(inner) + close,
  );
}
