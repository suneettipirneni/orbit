import { createContext, useContext, useRef, type DragEvent, type ReactNode } from "react";
import type { CardBatch } from "./use-card-batch";
import type { SourceNode } from "./sources/source-nodes";

const Context = createContext<{
  row: (
    id: number,
    checkedOnly?: boolean,
  ) => {
    draggable: boolean;
    onDragStart: (event: DragEvent) => void;
    onDragEnd: () => void;
  };
  accepts: (node: SourceNode) => boolean;
  drop: (node: SourceNode) => void;
} | null>(null);

interface CardDeckDragProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Content rendered inside this component. */
  children: ReactNode;
}

/** A browser-local gesture. External drag payloads never become collection IDs. */
export function CardDeckDrag({ batch, disabled, children }: CardDeckDragProps) {
  const moving = useRef<number[] | null>(null);
  const accepts = (node: SourceNode) =>
    !disabled && !batch.saving && !!moving.current && node.deckId !== undefined;
  return (
    <Context
      value={{
        row(id, checkedOnly = false) {
          const allowed = !checkedOnly || batch.ids.has(id);
          return {
            draggable: allowed && !disabled && !batch.saving,
            onDragStart(event) {
              if (!allowed || disabled || batch.saving) {
                event.preventDefault();
                return;
              }
              moving.current = batch.ids.has(id) ? [...batch.ids] : [id];
              batch.dispatch({ type: "contextRow", id });
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("application/x-orbit-card-selection", "internal");
              event.stopPropagation();
            },
            onDragEnd() {
              moving.current = null;
            },
          };
        },
        accepts,
        drop(node) {
          if (!accepts(node)) return;
          const ids = moving.current!;
          moving.current = null;
          void batch.move(
            { id: node.deckId!, path: node.term?.kind === "deck" ? node.term.value : node.label },
            ids,
          );
        },
      }}
    >
      {children}
    </Context>
  );
}

export const useCardDeckDrag = () => useContext(Context);
