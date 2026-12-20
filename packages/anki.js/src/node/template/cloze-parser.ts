// The pinned Anki parser accepts nested deletions up to ten levels, including
// multiple comma-separated card numbers on a single deletion.
export interface Cloze {
  /** Positions in the original card or field order. */
  ordinals: number[];
  /** Nested entries belonging to this cloze. */
  children: ClozeNode[];
  /** Optional guidance shown before revealing the answer. */
  hint: string;
}
export type ClozeNode = string | Cloze;

export function parseClozes(source: string): ClozeNode[] {
  const roots: ClozeNode[] = [];
  const stack: Cloze[] = [];
  function appendText(text: string) {
    if (!text) return;
    const parent = stack.at(-1);
    if (!parent) {
      roots.push(text);
      return;
    }
    const split = text.startsWith("image-occlusion:") ? -1 : text.indexOf("::");
    if (split >= 0) {
      parent.hint = text.slice(split + 2);
      text = text.slice(0, split);
    }
    parent.children.push(text);
  }
  let position = 0;
  for (const match of source.matchAll(/\{\{c([0-9,]+)::|\}\}/g)) {
    if (match[1] !== undefined) {
      const numbers = match[1]
        .split(",")
        .filter(Boolean)
        .map(Number)
        .filter((n) => n <= 65535);
      if (!numbers.length) continue;
      appendText(source.slice(position, match.index));
      if (stack.length < 10) {
        stack.push({
          ordinals: [...new Set(numbers)].sort((a, b) => a - b),
          children: [],
          hint: "...",
        });
      }
    } else {
      appendText(source.slice(position, match.index));
      const closed = stack.pop();
      (stack.at(-1)?.children ?? roots).push(closed ?? "}}");
    }
    position = match.index! + match[0].length;
  }
  appendText(source.slice(position));
  return roots;
}

export function* deletions(nodes: ClozeNode[]): Generator<Cloze> {
  for (const node of nodes) {
    if (typeof node !== "string") {
      yield node;
      yield* deletions(node.children);
    }
  }
}

export function hasClozeNumber(text: string, number: number) {
  if (number < 1) return false;
  for (const node of deletions(parseClozes(text))) {
    if (node.ordinals.includes(number)) return true;
  }
  return false;
}
