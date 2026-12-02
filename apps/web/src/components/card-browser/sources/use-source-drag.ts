import { useRef, useState, type DragEvent } from "react";
import type { SourceNode } from "./source-nodes";
import { useCardDeckDrag } from "../card-deck-drag";

export type MoveSource = (source: SourceNode[], target: SourceNode) => void;
const path = (node: SourceNode) =>
  node.term?.kind === "deck" || node.term?.kind === "tag" ? node.term.value : undefined;
const kind = (node: SourceNode) =>
  node.deckId !== undefined ? "decks" : node.term?.kind === "tag" ? "tags" : undefined;

/** Only accept a branch started in this tree; never deserialize external drag data. */
export function useSourceDrag(move?: MoveSource, selected: SourceNode[] = []) {
  const cards = useCardDeckDrag();
  const source = useRef<SourceNode[]>([]);
  const [over, setOver] = useState<string>();
  function accepts(target: SourceNode) {
    const items = source.current;
    if (!items.length || !move) return false;
    return items.every((item) => {
      if (item.key === target.key) return false;
      const category = kind(item);
      if (!category || (kind(target) !== category && target.key !== category)) return false;
      const parent = path(target),
        name = path(item);
      return (
        !parent || !name || !parent.toLocaleLowerCase().startsWith(name.toLocaleLowerCase() + "::")
      );
    });
  }
  return {
    over,
    props(node: SourceNode) {
      return {
        draggable: !!move && !!kind(node),
        onDragStart(event: DragEvent<HTMLElement>) {
          if (!move || !kind(node)) return;
          source.current = selected.some((item) => item.key === node.key) ? selected : [node];
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("application/x-orbit-source", node.key);
        },
        onDragOver(event: DragEvent<HTMLElement>) {
          if (!accepts(node) && !cards?.accepts(node)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setOver(node.key);
        },
        onDragLeave() {
          setOver(undefined);
        },
        onDragEnd() {
          source.current = [];
          setOver(undefined);
        },
        onDrop(event: DragEvent<HTMLElement>) {
          if (cards?.accepts(node)) {
            event.preventDefault();
            setOver(undefined);
            cards.drop(node);
            return;
          }
          if (!accepts(node)) return;
          event.preventDefault();
          const item = source.current!;
          source.current = [];
          setOver(undefined);
          move?.(item, node);
        },
      };
    },
  };
}
